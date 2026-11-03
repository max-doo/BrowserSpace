# 数据模型与 Native Messaging 协议

> 草案 v0.1。以下 TypeScript / JSON 是面向实现的接口约定，不代表 Chrome 内置的数据结构。生产实现以 JSON Schema、严格校验和测试用例为准。

## 1. 持久化数据模型

```ts
type WorkspaceId = string;
type AppId = string;
type ShortcutId = string;

type Workspace = {
  id: WorkspaceId;          // 自生成 UUID，不使用 Chrome groupId
  name: string;
  icon?: string;
  color?: string;
  order: number;
  createdAt: string;        // ISO 8601
  updatedAt: string;
  lastActiveShortcutId?: ShortcutId;
};

type WebShortcut = {
  id: ShortcutId;
  workspaceId: WorkspaceId;
  type: 'web';
  name: string;
  url: string;
  pinnedInWorkspace: boolean;
  order: number;
};

type LocalApp = {
  id: AppId;
  workspaceId: WorkspaceId;
  type: 'local-web';
  name: string;
  icon?: string;
  previewUrl: string;        // http://127.0.0.1:<port>/
  healthUrl?: string;
  startupTimeoutMs: number;  // 例如 30000
  startMode: 'on_click';
  order: number;
  // 不存放任意可执行命令，敏感的启动参数由 Host 注册表维护
};

type WorkspaceSettings = {
  activeWorkspaceId?: WorkspaceId;
  organizationMode: 'tab-group-focus' | 'window-per-workspace';
  autoGroupNewTabs: boolean; // 默认 false
};
```

`LocalApp` 在扩展存储中只保留公开元数据和 `appId`；本地受信任注册表单独保存可执行程序、工作目录与参数，避免 Side Panel 的不可信内容变成命令执行入口。

## 2. Host 本地应用注册表

采用本地 JSON 或 SQLite，由 Native Host 持有。保存时要限制文件权限；最好直接通过 Host 的“经用户确认的注册流程”写入，而非接受普通网页直接写入。

```json
{
  "schemaVersion": 1,
  "apps": [
    {
      "appId": "local-vite-demo",
      "displayName": "My Vite Tool",
      "workingDirectory": "D:/Projects/my-vite-tool",
      "executable": "C:/Program Files/nodejs/npm.cmd",
      "arguments": ["run", "dev", "--", "--host", "127.0.0.1", "--port", "5173"],
      "previewUrl": "http://127.0.0.1:5173/",
      "healthUrl": "http://127.0.0.1:5173/",
      "startupTimeoutMs": 30000,
      "approvedByUser": true
    }
  ]
}
```

实际 `npm.cmd` 路径、项目路径和端口由用户电脑确定，上述值仅是示例。Windows 上启动 `.cmd` 的具体进程创建方法需由 Host 的 Windows 适配层封装，并防止命令注入；不要直接把 `executable + arguments.join(' ')` 拼成 shell 命令。

## 3. 运行时模型

```ts
type RuntimeBinding = {
  workspaceId: WorkspaceId;
  windowId: number;
  groupId?: number;
  tabIds: number[];
  lastActiveTabId?: number;
};

type LocalAppStatus =
  | 'unknown'
  | 'host_unavailable'
  | 'stopped'
  | 'starting'
  | 'ready'
  | 'failed'
  | 'port_conflict';
```

`RuntimeBinding` 必须在读取时与真实 Chrome `tabs` 和 `tabGroups` 数据核对。Chrome 重启后 `tabId` / `groupId` 可能变化，因此不能单凭旧缓存重建关联。

## 4. 扩展内部消息

Side Panel 只发送业务动作；具体 Chrome API 和 Native Messaging 由 Background 处理。

```ts
type ExtensionRequest =
  | { type: 'WORKSPACE_CREATE'; name: string }
  | { type: 'WORKSPACE_ACTIVATE'; workspaceId: string; windowId?: number }
  | { type: 'WORKSPACE_REMOVE'; workspaceId: string; closeTabs?: boolean }
  | { type: 'WEB_SHORTCUT_OPEN'; shortcutId: string }
  | { type: 'LOCAL_APP_OPEN'; appId: string; workspaceId: string }
  | { type: 'LOCAL_APP_STATUS'; appId: string }
  | { type: 'LOCAL_APP_STOP'; appId: string };

type ExtensionResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } };
```

## 5. Native Messaging 协议

### 5.1 通信格式

- Native Messaging Host 名称示例：`dev.workspace.local_host`。
- Host 由 Windows 安装程序注册，只允许当前扩展 ID 连接。
- 双向消息结构：本机字节序的 **uint32 长度前缀** + UTF-8 JSON 对象。
- Host stdout 只写协议帧；日志进入 stderr 或独立文件。
- 每条消息包含 `protocolVersion`、`requestId` 和 `type`；响应按 `requestId` 关联。
- 首版建议一个请求一个响应；需要实时日志时再引入长连接和事件消息。

### 5.2 请求：获取状态

```json
{
  "protocolVersion": 1,
  "requestId": "req-001",
  "type": "APP_STATUS",
  "payload": {
    "appId": "local-vite-demo"
  }
}
```

### 5.3 请求：启动应用

```json
{
  "protocolVersion": 1,
  "requestId": "req-002",
  "type": "APP_START",
  "payload": {
    "appId": "local-vite-demo"
  }
}
```

Host 收到 `appId` 后从本地已授权注册表读取 `workingDirectory`、`executable` 和 `arguments`，不能把来自 Side Panel 或任意网页的未校验命令当作信任输入。

### 5.4 启动成功响应

```json
{
  "protocolVersion": 1,
  "requestId": "req-002",
  "ok": true,
  "data": {
    "appId": "local-vite-demo",
    "status": "ready",
    "previewUrl": "http://127.0.0.1:5173/",
    "reusedExistingProcess": false,
    "managedByHost": true
  }
}
```

若 Host 探测到该地址已有一个运行中的**未托管服务**，应先区分“已确认目标服务”与“未知端口占用”；不能凭 HTTP 200 就标记 `managedByHost: true`。

### 5.5 出错响应

```json
{
  "protocolVersion": 1,
  "requestId": "req-002",
  "ok": false,
  "error": {
    "code": "START_TIMEOUT",
    "message": "启动进程后 30 秒内服务仍未就绪",
    "retryable": true
  }
}
```

### 5.6 Host 注册命令

`APP_REGISTER`、`APP_UPDATE`、`APP_UNREGISTER` 属于特权命令：必须来自用户在扩展可信设置页面上的明确操作，并经 Host 完成路径和可执行程序校验。推荐 Host 发出逐次确认流程或要求确认令牌；不允许 Content Script 发起注册或修改。MVP 可以先提供本地命令行工具完成注册，浏览器中只负责显示和启动已注册工具。

第一轮只实现本地受信配置：Milestone 0/1 不接入本地应用，Milestone 2 展示并启动本地注册的工具，Milestone 3 再补齐经用户确认的注册/编辑链路。

Milestone 2 在浏览器中关联工具时，用户从 Host 返回的已批准目录中选择 appId 和 Workspace。增加只读 `APP_LIST` 请求（空 payload），响应仅返回 `appId/displayName/previewUrl/healthUrl/startupTimeoutMs` 等公开元数据；不向侧栏返回工作目录、可执行文件、参数或环境变量。Host 的 `previewUrl` 是启动响应的权威值，扩展不得使用过时元数据重定向到另一地址。

## 6. 建议错误码

| code | 场景 | UI 提示建议 |
|---|---|---|
| `HOST_NOT_INSTALLED` | Windows 未注册或找不到 Host | 安装本地服务组件 |
| `HOST_DISCONNECTED` | Native Messaging 通道中断 | 检查安装并重试 |
| `APP_NOT_FOUND` | appId 不在受信任注册表 | 重新注册本地应用 |
| `APP_CONFIG_INVALID` | 路径/程序/参数不合法 | 检查项目配置 |
| `PATH_NOT_FOUND` | 项目路径不存在 | 修改目录 |
| `EXECUTABLE_NOT_FOUND` | npm/python 等执行程序不存在 | 检查开发环境 |
| `PORT_CONFLICT` | 指定端口已有未知服务 | 关闭冲突服务或更换端口 |
| `START_FAILED` | 子进程创建失败或立即退出 | 查看日志 |
| `START_TIMEOUT` | 服务未在指定时间就绪 | 查看日志并重试 |
| `HEALTH_CHECK_FAILED` | 目标服务响应异常 | 查看健康检查配置 |
| `PROCESS_NOT_OWNED` | 请求停止非 Host 托管的进程 | 不允许操作该进程 |
| `PROTOCOL_VERSION_UNSUPPORTED` | 协议版本不匹配 | 更新本地组件 |
| `PERMISSION_DENIED` | 未授权的本地操作 | 在可信设置页授权 |
| `OPERATION_NOT_SUPPORTED` | 当前版本未提供安全停止或配置写入 | 当前版本不支持此操作 |

## 7. 请求时序与幂等

- 对同一用户、同一 `appId` 的并发 `APP_START` 使用跨 Host 进程互斥（如 Windows 命名 Mutex）；锁内重新校验持久状态与监听进程，避免 `sendNativeMessage` 创建的多个 Host 启动两份服务。只在单进程内持有锁不满足要求。
- `requestId` 用于追踪单次消息，不能代替 `appId` 级去重。
- `APP_STATUS` 应是无副作用查询；`APP_START` 可重复调用，但不应重复启动正在运行的项目。
- 应用服务启动完成后，在浏览器层使用工作区与应用关联缓存，优先激活现有标签，再决定是否新建。
- 对 `APP_STOP` 必须验证所有权，禁止通过未知 PID、端口号或名称直接结束进程。
- Native Host 发给 Chrome 的单条消息不得超过 1 MiB；首版双向主动限制到 64 KiB，拒绝超限帧后退出。日志需截断，不把完整启动日志塞进响应。
- `previewUrl/healthUrl` 首版仅允许显式的 HTTP(S) 回环地址（`127.0.0.1`、`localhost`、`[::1]`），禁止 URL 内嵌凭证，检查每次重定向目标仍是允许的回环地址。启动和检测使用 Host 的已授权配置，不接受网页覆盖配置。
- 暂不支持的 `APP_STOP` 明确返回 `OPERATION_NOT_SUPPORTED`。请求版本、requestId、appId 和响应关联均需严格检查；`APP_STATUS` 不隐式启动项目。

## 8. Windows Native Host Manifest 样例

```json
{
  "name": "dev.workspace.local_host",
  "description": "Workspace Local App Manager",
  "path": "C:\\Path\\To\\workspace-local-host.exe",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://REPLACE_WITH_ACTUAL_EXTENSION_ID/"
  ]
}
```

当前用户注册表位置：

```powershell
reg add "HKCU\Software\Google\Chrome\NativeMessagingHosts\dev.workspace.local_host" /ve /t REG_SZ /d "C:\Path\To\native-host-manifest.json" /f
```

安装器应检查扩展 ID、Manifest 文件是否存在、Host EXE 路径是否可执行，并提供卸载时清理注册表项的流程。

## 9. 当前实现补充

运行时代码契约位于 `packages/contracts/workspace.ts`。本地传输保留 `protocolVersion: 1`、`requestId`、`type` 与 `payload`。Windows 双向帧上限为 64 KiB；来源只接受安装器登记的具体扩展 origin。

实际命令包括 `APP_LIST`、`APP_STATUS`、`APP_START`、`APP_STOP`、`APP_LOGS`、`APP_CONFIG`、`APP_REGISTER` 与 `APP_UNREGISTER`。`APP_REGISTER` 以 appId 做新建/更新；编辑运行中的应用前必须先停止。`APP_CONFIG` 仅由可信侧栏表单调用，可读取本机路径、程序和参数用于编辑；`APP_LIST` 只返回公开元数据、状态及受管标记。日志只返回尾部摘要。启动命令与目录不进入扩展持久存储或导出文件。

注册时需明确 `approvedByUser: true`；Host 验证真实目录、启动程序、参数数组、回环访问/健康地址及 5–180 秒超时。参数、工作目录等形成进程配置指纹，指纹改变时不会将旧服务视作新配置已就绪。停止验证 PID、创建时间、可执行路径和命名 Job，随后结束该 Job，未知端口不会被结束。

Native Gateway 使用按用户命名的 Windows Mutex 创建单个独立 manager；manager 用 appId 锁保证各 Gateway 并发请求不重复启动。受管 App 持有自身 Job 的句柄，manager 重建后可重新打开。HTTP IPC 只监听随机回环端口，使用仅当前用户数据目录可读取的随机 Token，不向普通网页开放。

## 10. 官方协议参考

- https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
- https://developer.chrome.com/docs/extensions/reference/api/tabs
- https://developer.chrome.com/docs/extensions/reference/api/tabGroups
- https://developer.chrome.com/docs/extensions/reference/api/storage
