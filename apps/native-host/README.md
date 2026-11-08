# Windows Native Host

Go 单文件程序，同时提供 Native Messaging Gateway 与独立管理进程。安装、应用配置和使用方式见项目根目录 README。

```powershell
go test ./...
go build -trimpath -o ../../dist/native-host/workspace-local-host.exe .
```

Host 只接受安装器允许的扩展来源，按 4 字节小端长度前缀收发 UTF-8 JSON，单帧上限 64 KiB。stdout 仅用于协议消息。管理进程监听随机回环端口，以本机受限目录中的随机 Token 验证请求；普通网页没有调用接口或 CORS 授权。

Native Gateway 以 Windows 命名互斥启动唯一管理进程，管理进程按 appId 串行执行启动与停止。项目以挂起状态创建，加入单独 Job 后才恢复执行；只继承日志、标准输入和本 Job 的指定句柄。项目持有 Job 句柄，以便管理进程退出后重新打开并核验归属。

停止校验 PID、创建时间、可执行路径、Job 归属；监听身份通过 TCP owner 表核验。不会按端口、进程名或未经验证的 PID 结束外部进程。没有验证身份时拒绝停止。

CLI：`--initialize` 初始化空注册表；`--shutdown` 关闭管理进程但保留应用；`--call` 供本机协议诊断；正常 Native 调用的首参数必须是允许的扩展来源。应用配置默认位于 `%LOCALAPPDATA%\BrowserSpace\apps.json`（兼容旧路径 `%LOCALAPPDATA%\TabSpace\apps.json` 与 `%LOCALAPPDATA%\WorkspaceLocalApps\apps.json`），原始日志包含项目输出，需按本机敏感数据对待。
