# RunNest M2 工作区与服务配置

## 启动

在项目根目录用 PowerShell 执行 `npm run tauri dev`。需要 Java 17 或更高版本、Maven、Node、Rust 和 Windows 构建工具。变更 Java 后先退出当前桌面实例，再重新运行该命令。

Tauri 的开发启动钩子先运行 Maven 打包 core/target/runnest.jar，再启动 Vite。主窗口首次请求工作区时，Rust 启动 Java 子进程。当前配置读写采用 UTF-8、每行一条 JSON 的私有标准输入输出管道，支持 list、select、save。Java 独占数据库写入职责。Windows 默认数据文件位于 `%APPDATA%\com.tauri-app.app\runnest.db`。仅运行 Vite 无法访问这个管道。

## 手工验收

1. 选择一个已有目录并确认项目名。添加 api 服务，工作目录填点号，命令填 java -version，就绪端口留空。这里只保存命令。
2. 添加 web 服务并勾选依赖 api。填写非敏感环境变量 MODE=local。所有配置均明文存储，请勿填写密钥。
3. 编辑 api 使其依赖 web。保存应失败，取消后原配置仍在。删除被依赖的服务之前需要先解除依赖。
4. 在右栏填写便签并点击保存。切换项目前先保存编辑，未保存草稿不会持久化。
5. 切换两个项目，完全关闭后重新启动，检查最近工作区、便签和服务配置。进程管理和实时日志分别属于 M3 和 M4。

## 回归测试

在项目根目录运行。Windows 的 Rust 测试程序需要单独嵌入 Common Controls v6 清单，正常桌面构建使用 Tauri 自带清单。

```powershell
mvn -f core/pom.xml package
npm run test:run
npm run build
$env:RUNNEST_TEST_MANIFEST = '1'
try {
    cargo test --manifest-path src-tauri/Cargo.toml --lib -- --include-ignored
} finally {
    Remove-Item Env:RUNNEST_TEST_MANIFEST
}
cargo build --manifest-path src-tauri/Cargo.toml
```

Rust 集成测试使用临时目录启动真实 Java 进程，写入并重启验证。安装包携带 Java 运行时和 JAR 的工作留到 M5。
