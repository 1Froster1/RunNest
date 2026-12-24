# RunNest 四天代码与架构学习计划

每天投入约 3～4 小时，重点学习 Java 核心和跨进程通信。React 与 Rust 先掌握项目中用到的部分。目标是能够独立运行和调试项目、画出数据流，并准确介绍自己理解和完成的工作。

## 第一天：整体架构与项目运行

先运行客户端，实际添加项目、配置服务、启动、查看日志并停止。

阅读顺序：

1. `src/main.tsx`、`src/App.tsx`：前端入口与初始化。
2. `src/components/layout/MainWindow.tsx`：主界面和工作区。
3. `src-tauri/src/workspace.rs`：Rust 启动 Java 与发送请求。
4. `core/src/main/java/dev/devdock/RunNest.java`：Java 接收和分发请求。

画出架构图并标注数据流：

```text
React 界面
  │ Tauri IPC
  ▼
Rust 桌面端
  │ 标准输入输出 + JSON
  ▼
Java Core
  ├── SQLite
  ├── 本地服务进程
  └── SSE → React 日志面板
```

验收：能说明各层职责，以及客户端如何启动 Java Core。注意当前 Java 业务入口是标准输入输出的 JSON 消息循环，实时日志通过本机 SSE 传输。

## 第二天：工作区、数据库与项目识别

阅读：

1. `src/components/layout/WorkspaceEditor.tsx`：服务配置和便签。
2. `src/services/workspaces.ts`：前端工作区请求。
3. `core/src/main/java/dev/devdock/WorkspaceStore.java`：SQLite 与配置校验。
4. `core/src/main/java/dev/devdock/Discovery.java`：项目和 Python 环境识别。

追踪一次保存，从填写配置、发送 `save`、Java 校验、事务写入 SQLite，到重启后通过 `list` 恢复。

练习：添加两个存在依赖关系的服务，尝试配置循环依赖，观察保存结果并找到校验代码。

验收：能说明 SQLite 保存的内容、事务的作用和循环依赖检测方式。

## 第三天：服务进程与实时日志

重点阅读 `core/src/main/java/dev/devdock/Supervisor.java`：

| 方法或概念 | 学习问题 |
| --- | --- |
| `control`、`queue` | 启动请求如何进入等待队列 |
| `tick`、`advance` | 依赖未就绪时如何等待 |
| `ProcessBuilder` | 本地命令如何变成子进程 |
| 端口检查 | 什么情况下认为服务就绪 |
| `terminate` | 停止时如何处理子进程 |
| `drain` | stdout 和 stderr 如何读取 |

继续阅读 `EventStream.java`、`src/services/runtime.ts`、`src/hooks/use-runtime.ts` 和 `src/components/layout/RuntimePanel.tsx`。

画出日志链路：

```text
子进程输出 → Java 读取 → 内存缓冲 → SSE → React → 日志面板
```

练习：启动一个定时输出日志的服务，观察 PID 和日志；再配置被占用的端口，观察失败状态。

验收：能解释依赖顺序、端口就绪、进程停止、日志缓冲和 SSE 断线恢复，也能说出进程树清理与端口检查的局限。

## 第四天：测试、调试与项目表达

在项目根目录执行：

```powershell
npm run test:run
mvn -f core/pom.xml test
```

重点阅读 `SupervisorTest.java`、`WorkspaceStoreTest.java` 和 `src/components/layout/RuntimePanel.test.tsx`。

练习：让一个测试服务启动失败，根据日志和退出码定位原因，修改配置并重试。

准备两分钟项目介绍：RunNest 是本地优先的开发者工作台，管理多服务项目的配置、依赖和日志。客户端使用 React 和 Tauri，Java Core 管理本地进程，SQLite 保存工作区配置，SSE 推送状态和日志。

只将自己实际理解、参与和验证过的内容作为个人工作介绍。环境检查与准备任务目前是方案，不能写成已完成。

## 每日学习节奏

1. 运行并操作当天研究的功能。
2. 阅读对应调用链，记录输入、输出和关键状态。
3. 使用断点、日志或测试验证理解。
4. 不看代码复述流程和已知限制。

## 四天后的最低验收标准

1. React、Rust 和 Java 分别负责什么，如何通信？
2. 工作区保存到重启恢复，数据经过哪些地方？
3. 点击启动后，`ProcessBuilder` 在什么条件下被调用？
4. 依赖服务启动失败后，下游为什么不会继续启动？
5. 日志从子进程到界面经过哪些环节？
6. 当前项目有哪些限制，下一步如何改进？

## 第一课调用链

追踪“点击启动后如何创建本地进程”：`RuntimePanel.tsx` 的 `ServiceActions` → `use-runtime.ts` 的 `run` → `runtime.ts` 的 `control` → `workspace.rs` 的 `workspace_request` → `RunNest.java` 的 `start` 分支 → `Supervisor.java` 的 `control`、`advance` 和 `ProcessBuilder`。、、



| 顺序 | 文件（相对项目根目录）                               | 看什么                         |
| ---- | ---------------------------------------------------- | ------------------------------ |
| 1    | `src/services/workspaces.ts`                         | 项目和服务的数据结构、项目请求 |
| 2    | `src/components/layout/WorkspaceEditor.tsx`          | 编辑项目、服务配置、备注和保存 |
| 3    | `core/src/main/java/dev/devdock/RunNest.java`        | Java 如何接收并分发业务请求    |
| 4    | `core/src/main/java/dev/devdock/WorkspaceStore.java` | 项目数据如何存储、查询和更新   |
| 5    | `src/components/layout/DiscoveryPanel.tsx`           | 扫描项目、选择导入的服务       |
| 6    | `src/services/discovery.ts`                          | 扫描请求与结果                 |
| 7    | `core/src/main/java/dev/devdock/Discovery.java`      | 识别项目中的服务               |
| 8    | `src/components/layout/RuntimePanel.tsx`             | 启动、停止、重启及运行信息     |
| 9    | `src/hooks/use-runtime.ts`                           | 运行状态相关逻辑               |
| 10   | `src/services/runtime.ts`                            | 运行控制和事件接口             |
| 11   | `core/src/main/java/dev/devdock/Supervisor.java`     | 实际管理服务进程               |
| 12   | `core/src/main/java/dev/devdock/EventStream.java`    | 推送运行事件                   |
