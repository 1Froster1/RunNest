# 本地打包资源

Windows 安装包需要 Java 17 x64 运行时。将运行时完整解压到 `runtime/`，确保存在 `runtime/bin/java.exe`，并保留 `conf/`、`lib/`、`legal/` 等文件及许可证。

`runtime/` 由 `.gitignore` 排除，本地文件保留，不提交第三方二进制。首次克隆仓库后，开发者需在打包前自行准备运行时。详细步骤见根目录 [README](../../README.md) 的 Windows 安装包构建说明。

Java Core JAR 由 Maven 在 `core/target/runnest.jar` 生成，也不提交到 Git。Tauri 的 `bundle.resources` 会在打包时将运行时和 JAR 加入安装程序。
