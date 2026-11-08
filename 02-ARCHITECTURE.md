# 技术架构设计｜BrowserSpace (Chrome 工作区与本地应用扩展)

> 版本：v0.1  
> 原则：尽量复用 Chrome 原生能力，最小权限、本地优先、明确浏览器扩展边界。

## 1. 方案结论与能力边界

| 目标能力 | 建议实现 | 结论 |
|---|---|---|
| 工作区独立名称、排序、配置 | 扩展侧栏 + `chrome.storage.local` | 可实现 |
| 在工作区中组织多个标签页 | `chrome.tabs` + `chrome.tabGroups` | 可实现 |
| 在 Chrome 原生垂直标签栏顶部插入 Workspace 切换器 | 无相应公开浏览器 UI 扩展插槽 | 普通扩展不可直接实现 |
| 切换 Workspace 后原生标签栏仅显示目标组 | 原生 API 没有任意隐藏单个标签组的能力 | 不可严格实现；可折叠或分窗口 |
| 普通网站继续享有 Chrome 原生功能 | 直接在 Chrome Tabs 打开 | 可实现 |
| 点击本地项目自动启动开发服务器 | Native Messaging + Windows Host | 可实现 |
| 本地服务健康检查和状态显示 | Host 执行健康检测与进程管理 | 可实现 |
| 任意网页自由递归分屏 | 超出本项目核心范围 | 不作为 MVP |

Chrome 已在 2026 年引入原生垂直标签栏，但它并未因此变成可被普通扩展修改的浏览器外壳。设计稿不得将 Side Panel UI 误标为“已经嵌入原生标签栏”。

## 2. 系统结构

```mermaid
flowchart TB
    U[用户] --> UI[Chrome 扩展 Side Panel / React]
    UI --> BG[MV3 Service Worker]
    BG --> T[Chrome Tabs / Tab Groups APIs]
    BG --> S[Chrome Storage API]
    BG --> NM[Native Messaging API]
    NM --> HOST[Windows Native Host / Go]
    HOST --> REG[本地应用注册表和进程记录]
    HOST --> PROC[启动和监控受托进程]
    PROC --> APP[Vite / Next.js / FastAPI 等服务]
    T --> PAGE[Chrome 原生网页标签]
    APP --> PAGE
```

UI 不直接操作系统命令，Service Worker 充当权限和消息边界。Native Host 仅执行用户在扩展 UI 中显式登记、经过校验且已授权的本地任务。

### 2.1 扩展前端

推荐：React + TypeScript + Vite（打包为 Chrome MV3 扩展）；状态管理可使用简单 Store，不要求复杂框架。主要视图：WorkspaceSwitcher、TabList、LocalAppList、LocalAppEditor、RuntimeStatus。

### 2.2 扩展 Service Worker

负责标签事件监听、分组/切换协调、持久化调度与 Native Messaging 请求。**不要依赖 Service Worker 的内存常驻**：每次事件触发都可以从持久存储恢复必要状态。监听器在模块顶层同步注册，以符合 MV3 事件生命周期。

关键 API：`chrome.tabs.query/create/update/group`、`chrome.tabGroups.query/update`、`chrome.windows.*`、`chrome.storage.local`、`chrome.runtime.sendNativeMessage` / `connectNative`、`chrome.sidePanel`。

### 2.3 Windows Native Host

推荐 Go 构建单文件 `.exe`，方便作为 Windows Native Messaging Host 安装，不依赖用户本地 Node 环境。Host 负责：路径验证、启动程序白名单/显式授权、进程创建、服务检测、诊断、日志、进程身份校验与受控停止。

Native Messaging 使用：**4 字节本机字节序长度前缀 + UTF-8 JSON 正文**。标准输出仅允许协议消息，诊断写入 `stderr` 或日志文件。Windows 通过 `HKCU\Software\Google\Chrome\NativeMessagingHosts\<host-name>` 注册 Host manifest，`allowed_origins` 必须填写具体扩展 ID，不支持通配符。

`sendNativeMessage()` 可以满足单次检查/启动请求，但如果需要持续状态推送可以使用 `connectNative()`。需要明确：Native Host 连接断开或退出不应导致已启动项目无意终止；服务守护、进程记录与回收策略必须单独实现。

`sendNativeMessage()` 每次请求会创建独立 Host 进程。因此启动互斥必须跨 Host 进程生效，例如按用户和 appId 命名的 Windows Mutex；普通 Go mutex 或扩展内请求去重不能单独保证唯一实例。锁内须重新读取持久状态、检查进程身份，再决定是否启动。

Milestone 2 先验证真实 Native Messaging 连接关闭、Host 退出和 Chrome 退出时子进程能否存活，再实现启动闭环。仅写 PID 文件、重定向日志或添加 detached 标志都不能代替该验证；若当前 Windows/Chrome 的进程约束需要独立进程管理器，则在此时实现最小必要方案，不把服务生命周期推迟到 Milestone 3。

## 3. Workspace 标签映射策略

### 3.1 默认模式：Tab Group Focus

每个 Workspace 在同一个 Chrome 普通窗口中映射到一个原生 Tab Group；切换时仅调整各组 `collapsed` 属性并激活目标标签。

优点：保持在同一个窗口，不破坏标签会话，开发简单。  
限制：折叠的标签组标题依然在原生垂直栏显示；不能像 Zen 那样让其他工作区标签彻底消失。**这是设计已知限制，不是未完成的 Bug。**

对同一个逻辑 Workspace 在多个 Chrome 窗口的情况，采用 `(workspaceId, windowId) -> groupId` 运行时映射；不同窗口需要独立 Tab Group。切换事件默认只管理当前目标窗口，避免意外影响其他窗口。

### 3.2 备选模式：Window-per-Workspace

每个 Workspace 关联一个 Chrome 普通窗口，通过 `chrome.windows.update({focused:true})` 切换。优点是标签更独立；缺点是窗口数量增加、用户的浏览上下文也随窗口切换。此模式放 P1，不默认启用。

### 3.3 持久化和恢复

Chrome 的 `tabId`、`groupId`、`windowId` 是运行时标识，不能当作永久主键保存。持久对象使用自己生成的 `workspaceId`、`shortcutId`、`appId`。启动时：

1. 载入持久的 Workspace 与入口定义。
2. 查询当前窗口、标签和标签组。
3. 根据运行期已记录的映射（如尚有效）及受控元数据进行校验；必要时提示恢复，而非盲目重建所有标签。
4. 避免自动打开一堆重复的页面。明确区分“已保存入口”与“浏览器当前打开标签”。

不要依靠标签标题和 URL 完全相同来判断唯一实例，因为同 URL 可以合法打开多个标签。可在一次浏览器会话内通过 Tab ID 精确复用，重启后用已保存入口和有界的恢复策略重建映射。

### 3.4 事件同步

至少监听：`tabs.onCreated`、`tabs.onRemoved`、`tabs.onUpdated`、`tabs.onActivated`、`tabs.onMoved`、`tabs.onAttached`、`tabs.onDetached`、`tabGroups.onUpdated`、`windows.onRemoved`。部分处理器需按实际业务选择注册。事件可能交错，更新应幂等并可重算。

不要默认将所有用户新开的标签自动归入当前 Workspace；只有明确启用“自动归类”后才这样做，否则会干扰 Chrome 的正常使用。Pinned tabs 和扩展页面需特别处理。

## 4. 本地应用启动链路

```mermaid
sequenceDiagram
    actor User as 用户
    participant UI as Side Panel
    participant SW as Service Worker
    participant Host as Native Host
    participant Server as 本地 Web 服务
    participant Tab as Chrome Tab

    User->>UI: 点击本地应用
    UI->>SW: openLocalApp(appId, workspaceId)
    SW->>Host: APP_START {appId}
    Host->>Host: 验证已授权配置、检查状态
    alt 已识别服务运行中
      Host-->>SW: READY {url, reused:true}
    else 未运行
      Host->>Host: spawn 受控进程
      Host->>Server: 健康探测直到就绪/超时
      Host-->>SW: READY 或 ERROR
    end
    SW->>Tab: 查找已有标签；否则创建并分组
    SW-->>UI: 返回 tabId 和状态
```

### 4.1 必须处理的边界

- `port open` != `app healthy`：端口开放只说明有进程监听；可用健康 URL 或用户授权配置标识服务身份。无法确认时不要强制结束原进程。
- 健康检查与身份验证分开：通用 HTTP 200 和页面标题不是项目身份证明。托管服务需校验监听进程与已登记的进程树/创建时间；未托管服务仅在用户明确确认当前实例，或配置了可验证的响应标识后复用。无法识别的监听实例返回 `PORT_CONFLICT`；不得将其标记为受管，也不得据此停止进程。身份不明时宁可返回冲突，不强迫已有业务项目添加健康接口。
- `process started` != `server ready`：启动命令成功创建进程后仍要健康轮询。
- 同一 `appId` 并发启动请求必须去重（single flight）。
- 本地项目进程必须重定向 stdout/stderr 到日志文件或消费管道，不能继承 Host 的协议 stdout。
- 启动服务与打开标签要解耦，Chrome Service Worker 休眠后仍能查询服务状态。
- Host 进程与项目开发服务器的生命周期要解耦：短连接 Host 退出后，后台服务不应意外死亡；不要依赖只在 RAM 中保存 PID。
- “停止”应验证此前确由 Host 启动、进程创建时间和可执行路径匹配后执行；禁止按端口直接杀进程。
- 对 Node/npm 在 Windows 中的子进程树，需制定明确回收策略；可在强化版本中引入 Windows Job Object 或独立守护进程进行管理。
- 首版如暂不具备可靠的进程树所有权验证，`APP_STOP` 返回 `OPERATION_NOT_SUPPORTED`，UI 不提供停止按钮。不能先实现按 PID/端口强杀，再将安全保证留到后续阶段。

## 5. 配置、权限与安全

### 5.1 MV3 manifest 最小骨架（示意）

```json
{
  "manifest_version": 3,
  "name": "BrowserSpace - Your browser workspace, always by your side",
  "version": "0.1.0",
  "permissions": ["tabs", "tabGroups", "storage", "sidePanel", "nativeMessaging"],
  "background": {"service_worker": "background.js", "type": "module"},
  "side_panel": {"default_path": "sidepanel.html"},
  "action": {"default_title": "打开 BrowserSpace 侧栏"}
}
```

具体文件名以构建产物为准。优先不请求 `<all_urls>`；Chrome 标签管理及原生本地消息协议可以在较少权限下完成。健康检查由 Host 执行，避免扩展端为了请求任意 localhost 而扩大 `host_permissions`。如果需要获取标签标题、图标和 URL，保留 `tabs` 权限并解释用途。

### 5.2 Native Host 安全边界

- Host 只接受 `allowed_origins` 中的扩展；校验扩展来源和严格的 JSON 消息结构。
- Native Host 不接受网页任意命令或网页发来的 `command` 字段；扩展只传 `appId`，Host 从本机受信任注册表读取路径与命令。
- 首次注册/更改启动命令时要求用户在可信扩展设置界面确认；修改需审计。
- 仅允许本地项目目录，校验目录存在、路径解析结果、可执行程序及参数。
- 避免 `shell=true` 和直接拼接命令字符串；推荐执行文件和参数数组分离。Windows npm 需要解析为 `npm.cmd`，由合适的进程启动方式调用；命令解释器场景必须严格限制输入。
- 敏感配置不进入普通 Chrome storage；不得把系统环境变量、Token 或完整日志发送给网页。
- 默认无远程访问能力；监听地址优先 `127.0.0.1`；除非明确需要，否则不公开局域网地址。

## 6. 目录结构建议

```text
workspace-extension/
├── apps/
│   ├── extension/
│   │   ├── src/
│   │   │   ├── background/       # MV3 事件、标签/工作区服务
│   │   │   ├── sidepanel/        # React UI
│   │   │   ├── domain/           # 纯数据模型和状态迁移
│   │   │   ├── infra/            # Chrome API 封装 / 本地协议客户端
│   │   │   └── shared/
│   │   └── manifest.json
│   └── native-host/
│       ├── cmd/host/
│       ├── internal/protocol/
│       ├── internal/registry/
│       ├── internal/process/
│       └── internal/health/
├── packages/
│   └── contracts/               # JSON Schema、错误码、协议样例
├── installers/
│   └── windows/                  # 安装脚本/注册表写入/卸载
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
└── docs/
```

## 7. 关键技术决策（ADR 摘要）

| ADR | 决策 | 原因 |
|---|---|---|
| ADR-001 | 不 Fork Chromium | 先验证需求，避免 Chromium 编译与维护成本 |
| ADR-002 | 使用 Side Panel 做工作区 UI | 官方公开扩展能力，允许持久展示自定义界面 |
| ADR-003 | 默认使用 Tab Group Focus | 保留单窗口使用习惯，切换时不关闭标签 |
| ADR-004 | Go Native Host + 按需启动 | Windows 单文件部署，隔离系统权限 |
| ADR-005 | 工作区实体与运行时 Tab ID 分离 | 正确处理 Chrome 重启和多窗口 |
| ADR-006 | 本地项目以受信任 appId 请求启动 | 防止扩展页面/网页成为任意命令执行器 |

## 8. 官方参考（实现时再次确认）

- https://developer.chrome.com/docs/extensions/reference/api/sidePanel
- https://developer.chrome.com/docs/extensions/reference/api/tabs
- https://developer.chrome.com/docs/extensions/reference/api/tabGroups
- https://developer.chrome.com/docs/extensions/reference/api/windows
- https://developer.chrome.com/docs/extensions/reference/api/storage
- https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
- https://developer.chrome.com/docs/extensions/get-started/tutorial/service-worker-events
