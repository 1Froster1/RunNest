# RunNest

RunNest 是一款面向 Windows 的本地开发服务管理工具。将项目的后端、前端和其他本地进程放进同一工作区，集中配置启动命令、管理依赖顺序、检查启动条件并查看日志。

当前为早期预览版本，提供 Windows x64 安装包。安装包包含桌面界面、Java Core 和 Java 运行时，运行 RunNest 本身无需另外安装 Java、Node.js 或 Maven。

## 主要功能

- **工作区管理**：添加和切换本地项目，保存服务配置、项目便签和最近打开的工作区。
- **服务配置**：设置启动命令、相对工作目录、环境变量、服务依赖和可选的 TCP 就绪端口，保存时检查循环依赖和无效路径。
- **服务识别**：识别部分 Maven / Spring Boot、Vite 和 FastAPI 项目，生成候选配置，核对后再导入。普通 Python 脚本等项目可以手动配置。
- **进程管理**：单项或全部启动、停止，支持单项重启；按依赖顺序启动，避免重复启动，并报告端口冲突和失败原因。
- **实时日志**：集中查看标准输出、错误输出和运行事件，支持按服务筛选、搜索、清屏、暂停跟随，以及断线后按序号补读。
- **环境检查**：手动配置文件存在、目录存在和命令可用性检查，分别设置为阻止启动或仅提示。
- **准备任务**：确认完整命令后执行构建或安装依赖等任务，支持环境变量、超时、成功退出码、取消和重试，结束后重新检查关联项。
- **桌面体验**：提供主题切换、可折叠侧栏、快捷键和中英文界面。

## 安装与使用

从 [Releases](https://github.com/1Froster1/RunNest/releases) 下载 Windows x64 的 `*-setup.exe` 安装程序。若同时提供 `.sha256` 文件，可用它校验下载内容。

1. 安装并打开 RunNest，选择本地项目目录。
2. 手动添加服务，或使用“识别服务”并核对候选配置。
3. 按需添加检查项和准备任务。检查规则需要配置，“检查环境”不会自动推断项目的全部依赖。
4. 执行需要的准备任务，然后主动启动单项服务或全部服务。
5. 在日志面板查看输出，定位失败原因，修复后重试。

例如，一个 Python 服务可以配置为：

```text
名称：server
工作目录：.
启动命令：python Server.py
```

如果需要特定的虚拟环境，请在启动命令中填写对应 Python 解释器的完整路径。

### 服务、检查与准备任务的区别

| 类型     | 作用                                             | 示例                                        |
| -------- | ------------------------------------------------ | ------------------------------------------- |
| 服务     | 运行项目程序，通常持续运行                       | `python Server.py`                          |
| 环境检查 | 判断配置的启动条件是否满足                       | `Server.py` 是否存在、`python` 是否可用     |
| 准备任务 | 在启动前完成构建、依赖安装等操作，通常执行后退出 | `python -m pip install -r requirements.txt` |

准备任务不会随“启动全部”自动执行，完成后也不会自动启动服务。任务执行成功和检查通过是两个独立结果。

## 使用边界

- RunNest 随包提供的 Java 仅供内部 Core 使用。被管理项目所需的 Python、Node.js、Java、数据库及其他工具仍需自行准备。
- 当前主要支持非交互命令，不提供完整交互式终端。Windows 命令通过 `cmd.exe` 执行。
- 服务识别扫描项目根目录和下一层子目录，复杂项目可能需要手动调整候选配置。
- 端口就绪检查只确认本机 TCP 端口可连接，不验证服务身份、账号或业务健康状况。
- 准备任务运行前需要停止该工作区中的服务和其他准备任务；执行时不能启动该工作区的服务。
- 切换工作区会保留正在运行的服务。停止或正常退出时回收受管进程树；脱离父进程的守护程序及外部容器不保证随应用停止。
- 日志使用有界内存缓冲，退出应用后不保留完整日志。当前未启用自动更新。

## 数据与敏感配置

工作区、服务和准备任务配置由 Java Core 写入本地 SQLite 数据库。当前 Windows 数据目录为：

```text
%APPDATA%\com.tauri-app.app\
```

命令、便签和环境变量配置均为明文存储，请勿填写密码、访问令牌或私钥。服务进程会继承本机环境，可按需从外部环境提供敏感配置。仅执行自己核对过的命令，准备任务和服务具有当前用户的系统权限。

## 本地开发

开发需要 Node.js（当前使用 24.x）、npm、Rust stable、JDK 17 或更高版本、Maven，以及 Windows 的 MSVC C++ 构建工具、Windows SDK 和 WebView2。

在仓库根目录执行：

```powershell
npm ci
npm run tauri dev
```

开发启动钩子会先构建 Java Core，再启动 Vite 和 Tauri。仅执行 `npm run dev` 只能启动前端预览，无法使用完整的本机进程管理功能。修改 Java 代码后，需要退出并重新启动桌面开发实例。

### Windows 安装包构建

Java 运行时不提交到 Git。首次打包前，准备 Windows x64 Java 17 运行时，并将完整内容放入以下目录，保留其许可证文件：

```text
src-tauri/resources/runtime/
├── bin/java.exe
├── conf/
├── legal/
├── lib/
└── release
```

然后执行：

```powershell
mvn -f core/pom.xml -DskipTests package
npm run tauri build -- --bundles nsis
```

前端会自动构建并嵌入桌面程序，Core JAR 和 Java 运行时通过 Tauri 资源配置加入安装包。输出位置：

```text
src-tauri/target/release/bundle/nsis/
```

仓库中的自动发布工作流仍包含上游模板配置，当前请按上述本地流程打包并上传 Release 附件。

### 常用检查命令

```powershell
npm run typecheck
npm run lint
npm run ast:lint
npm run test:run
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

现有 `npm run check:all` 的 Rust 子脚本使用 Bash 的 `source`，在 Windows PowerShell 中可使用上面的直接 Cargo 命令。更多检查与测试说明见开发文档。

## 技术结构

| 部分       | 技术与职责                                                             |
| ---------- | ---------------------------------------------------------------------- |
| 桌面层     | Tauri 2、Rust：窗口、目录选择、类型化命令和 Core 生命周期              |
| 前端       | React 19、TypeScript、Vite、Tailwind CSS、shadcn/ui                    |
| 状态管理   | 组件状态、Zustand、TanStack Query                                      |
| Core       | Java 17 目标版本、Spring Boot 3、Maven：配置校验、进程管理与日志       |
| 存储与通信 | SQLite、Tauri / Java 私有标准输入输出管道、带临时令牌的本机 SSE 日志流 |

```text
src/                 React 界面、状态和前端服务
src-tauri/           Rust 桌面层与安装包配置
core/                Java Core
locales/             界面翻译
docs/developer/      开发文档
```

## 仓库提交范围

源码、依赖锁文件、构建配置、许可证和公共开发文档应提交到 Git。以下内容仅保留在本地，由 `.gitignore` 排除：

- `文档笔记/`、`docs/private/`、`docs/local/`、`.local/` 中的个人笔记和内部材料。
- `.env` 及环境专用文件、私钥、证书密钥库和 `secrets/` 等敏感配置。
- `node_modules/`、构建输出、随包 Java 运行时、安装程序、日志及本地数据库。

可以提交不含真实凭据的 `.env.example` 和 `.env.sample`。安装程序与校验文件通过 Releases 附件分发。忽略规则不会清除 Git 历史中的旧文件或旧凭据。

## 开发文档

- [开发文档索引](docs/developer/README.md)
- [架构说明](docs/developer/architecture-guide.md)
- [环境检查与准备任务](docs/developer/preparation.md)
- [构建与发布](docs/developer/releases.md)

## 开源许可与致谢

本项目基于 [tauri-react-template](https://github.com/3vand0ng/tauri-react-template) 开发，保留上游版权声明，采用 [MIT 许可证](LICENSE.md)。随包 Java 运行时及第三方依赖遵循各自许可证。
