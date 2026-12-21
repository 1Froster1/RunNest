# RunNest M3 / M4

在项目根目录重新执行 `npm run tauri dev`，由 Maven 构建 Java Core。单独运行 Vite 无法启动本机服务。仅运行自己核对过的命令，它们继承你的系统权限。环境变量和命令明文保存，不要填写密钥。

## 两个可直接验证的服务

选一个本地目录，两项服务工作目录都填 `.`，需安装 Node。先添加 api，填写就绪端口 18765。

```text
node -e "require('http').createServer((req,res)=>res.end('RunNest OK')).listen(18765,'127.0.0.1');setInterval(()=>console.log('api heartbeat'),2000)"
```

再添加 worker，依赖 api，端口留空。

```text
node -e "setInterval(()=>console.error('worker tick'),1500)"
```

1. 启动全部，观察 api 就绪后 worker 启动。访问 http://127.0.0.1:18765 查看响应。重复启动不应出现新 PID。
2. 选择 worker 并搜索 tick。暂停跟随、清屏，确认后续日志继续显示。重启 worker，确认仅 worker 的 PID 变化。
3. 停止全部，将 worker 改为 `node -e "console.error('demo failure');process.exit(7)"`。启动后应提示失败并保留错误输出和退出码。无就绪端口的命令以 0 退出显示已完成。
4. 停止全部或退出应用，确认端口释放。切换工作区会保留运行中的服务，日志和提示跟随当前工作区。

## 边界

- 只支持非交互命令。Windows 使用 cmd.exe。TCP 检测 127.0.0.1，超时 60 秒。未填写端口时仅判断进程存活。已启动的下游不会因上游后来退出而自动停止。
- 控制请求通过 Tauri 和 Java 私有管道发送。SSE 使用本机动态端口、来源白名单及临时令牌。每个项目保留最近 3000 条或 100 万字符，前端最多显示 2000 条。断线按最后序号补读，过期提示缺口。清屏仅清除当前视图。
- 日志按 UTF-8 读取，按行显示，超长行分段。应用退出后日志释放。SQLite run_history 保存已结束进程的时间、状态、PID 和可获得的退出码。
- 进程树清理依赖 Java ProcessHandle。脱离父进程的后台守护程序和外部容器不保证随应用停止。正常退出通过关闭管道通知 Core 回收进程。
- 自动化验证沿用 M2 验收文档中的命令。Java 集成测试需要 Node。
