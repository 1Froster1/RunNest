fn main() {
    println!("cargo:rerun-if-env-changed=RUNNEST_TEST_MANIFEST");
    if std::env::var_os("RUNNEST_TEST_MANIFEST").is_some() {
        // The Windows test harness also imports APIs from Common Controls v6.
        #[cfg(windows)]
        println!("cargo:rustc-link-arg=/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'");
        #[cfg(windows)]
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
    }
    tauri_build::build()
}
