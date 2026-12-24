# Environment checks and preparation

Workspace configuration optionally includes `checks` and `tasks`. Existing workspaces default to empty lists. Java Core stores these lists in the SQLite `preparation` table as JSON in the same transaction as service configuration; the existing workspace and service tables remain compatible.

Checks have an ID, name, owning service, type (`file`, `directory`, `command`), target, blocking flag and related task IDs. File and directory targets are relative to the workspace root, including when the owning service uses another working directory. Paths and existing symlink targets must remain inside that root. Command checks locate an executable path or search Core's inherited PATH/PATHEXT without executing the command. They check availability, not versions or application health.

Preparation tasks have an ID, name, complete shell command, relative working directory, environment overrides, timeout in seconds (1–86400), expected exit code and check IDs to rerun. Environment overrides are plain text. An interpreter can be selected by using its executable path in the command. The UI shows the directory, command and overrides in a confirmation dialog before requesting execution. Core requires an explicit `confirmed` flag.

## Runtime integration

All requests use the existing typed Tauri `workspaceRequest` command and private Java pipe:

- `inspect`: run configured checks and publish results.
- `prepare`: execute a confirmed saved task by ID.
- `cancel-prepare`: stop its managed process tree.
- `start` / `restart`: check the target services and their transitive dependencies before changing processes.

Blocking failures or unknown results reject the entire requested start/restart operation before stopping or launching any service. Advisory failures are shown in check results and written to runtime logs, and startup continues. Stop operations never require checks. Readiness ports remain managed by the existing Supervisor.

Preparation tasks reuse Supervisor process creation, stdout/stderr collection, bounded logs, process tree cleanup, SSE and run history. Their runtime names are reserved as `@task/<id>`; ordinary services cannot use this prefix. Start-all queues only services. Stop-all and application shutdown also stop preparation tasks. A task cannot run while another task or service is active in that workspace, and services cannot start while a preparation task is active. Repeated requests for the same active task do not create another process.

Tasks complete only after exiting with their configured success code. Timeout or another exit code fails the task. Cancellation stops it. On task completion, failure or cancellation, Core reruns the union of its explicit check IDs and checks that reference that task. Task status and check status remain separate: a successful command can leave a check failing. Services never start automatically after preparation.

SSE frames add a `checks` map with `passed`, `failed` or `unknown` results and reasons. Missing results are displayed as unchecked. Frontend drafts and transient results follow the existing component state pattern; persistent configuration flows through the workspace TanStack Query cache. New UI text uses locale keys; English is the fallback for languages without preparation translations.

## Manual walkthrough

Restart the desktop app using `npm run tauri dev` after Java changes. Add a service, then a blocking file check targeting `ready.txt`. Add a preparation task with working directory `.` and command `node -e "require('fs').writeFileSync('ready.txt','ready')"`, and associate the check. Startup should initially be blocked. Review and confirm the task, watch its output/status, and verify that the file check passes afterward. Start the service explicitly. Change the task to exit with a nonzero code or run a long command to inspect failure/cancellation and retry behavior.

Packaging Core and a Java runtime remains M5 work.
