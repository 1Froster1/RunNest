use std::{
    io::{BufRead, BufReader, Write},
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct Core(Mutex<Option<Session>>);

struct Session {
    child: Child,
    replies: mpsc::Receiver<String>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.child.stdin.take();
        // EOF lets Java stop its managed process trees before the JVM exits.
        for _ in 0..100 {
            if let Ok(Some(_)) = self.child.try_wait() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Session {
    fn start(app: &AppHandle) -> Result<Self, String> {
        let folder = app.path().app_data_dir().map_err(|e| e.to_string())?;
        let jar = if cfg!(debug_assertions) {
            std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../core/target/runnest.jar")
        } else {
            app.path()
                .resource_dir()
                .map_err(|e| e.to_string())?
                .join("runnest.jar")
        };
        Self::launch(jar, folder)
    }

    fn launch(jar: std::path::PathBuf, folder: std::path::PathBuf) -> Result<Self, String> {
        let mut command = Command::new("java");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .arg("-jar")
            .arg(jar)
            .arg(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .map_err(|e| e.to_string())?;
        let reader = BufReader::new(child.stdout.take().ok_or("Missing output")?);
        let (tx, replies) = mpsc::channel();
        std::thread::spawn(move || {
            for line in reader.lines().map_while(Result::ok) {
                if line.starts_with('{') && tx.send(line).is_err() {
                    break;
                }
            }
        });
        Ok(Self { child, replies })
    }

    fn request(&mut self, payload: &str) -> Result<String, String> {
        let pipe = self.child.stdin.as_mut().ok_or("Missing input")?;
        writeln!(pipe, "{payload}")
            .and_then(|()| pipe.flush())
            .map_err(|e| e.to_string())?;
        self.replies
            .recv_timeout(Duration::from_secs(25))
            .map_err(|e| e.to_string())
    }
}

impl Core {
    pub fn shutdown(&self) {
        if let Ok(mut guard) = self.0.lock() {
            guard.take();
        }
    }
}

#[test]
#[ignore = "requires mvn package and java"]
fn workspace_roundtrip() {
    let folder = std::env::temp_dir().join(format!(
        "runnest-{:?}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir(&folder).unwrap();
    let jar =
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../core/target/runnest.jar");
    let mut core = Session::launch(jar.clone(), folder.clone()).unwrap();
    let save = serde_json::json!({"action":"save","project":{"root":folder,"name":"项目","note":"便签","services":[{"name":"api","command":"demo","directory":".","dependencies":[],"environment":{"MODE":"local"}}]}});
    let saved = core.request(&save.to_string()).unwrap();
    drop(core);
    let mut core = Session::launch(jar, folder.clone()).unwrap();
    let read = core.request(r#"{"action":"list"}"#).unwrap();
    assert_eq!(saved, read);
    let data: serde_json::Value = serde_json::from_str(&read).unwrap();
    assert_eq!(data["projects"][0]["note"], "便签");
    assert_eq!(
        data["projects"][0]["services"][0]["environment"]["MODE"],
        "local"
    );
    drop(core);
    std::fs::remove_file(folder.join("runnest.db")).unwrap();
    std::fs::remove_dir(folder).unwrap();
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_request(app: AppHandle, payload: String) -> Result<String, String> {
    if payload.contains(['\n', '\r']) {
        return Err("Invalid request".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Core>();
        let mut guard = state.0.lock().map_err(|_| "Core unavailable")?;
        if guard.is_none() {
            *guard = Some(Session::start(&app)?);
        }
        let result = guard.as_mut().ok_or("Missing session")?.request(&payload);
        if result.is_err() {
            *guard = None;
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}
