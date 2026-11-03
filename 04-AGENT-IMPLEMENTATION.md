# Coding Agent 开发任务书

> 本文可以直接复制到 Agent 的任务上下文中。请与 `01-PRD.md`、`02-ARCHITECTURE.md`、`03-PROTOCOLS.md` 和参考截图一起提供给 Agent。

> 当前实现与验证状态见 [开发验收记录](docs/development-validation.md)。本轮按用户后续要求连续开发剩余阶段，阶段间进行检查，不再以“一次只交付一个阶段”中断任务。浏览器实机验收与代码完成分开记录。

## 1. 开发目标

实现一个 Windows Chrome 扩展：在 Chrome 中使用单独的 Side Panel 管理 Zen 风格 Workspace，把多个 Chrome 标签整理成可切换的工作区；针对已注册的本地 Web 项目，点击应用即可由 Windows Native Messaging Host 启动开发服务器、等待服务就绪，并在对应工作区打开预览标签。

**必须遵守能力边界**：不得声称普通扩展可以在 Chrome 原生垂直标签栏中插入自定义组件，也不得为了模仿 Zen 而用关闭其他工作区标签的方式制造“隐藏”效果。默认使用 Tab Groups 折叠策略，不重写 Chromium。

## 2. 技术约束

- 扩展：Chrome Manifest V3、React、TypeScript、Vite。
- Workspace：`chrome.sidePanel`、`chrome.tabs`、`chrome.tabGroups`、`chrome.storage.local`。
- Windows Native Host：Go 单文件可执行程序；通过 Native Messaging 与扩展通信。
- 安全：不得在扩展网页上下文直接执行系统命令；启动只能传受信任的 `appId`；不得让普通网页或 Content Script 转发任意启动命令。
- 测试：TypeScript 单元测试 + Chrome 实机手动测试；Native Host 协议和进程管理要具备独立测试。
- 平台：优先 Windows 11；不要求首版支持 macOS/Linux。
- UI：深色优先、极简；参考 `references/chrome-vertical-tabs-reference.png` 的信息密度与图标排布，但不要虚构“原生垂直标签栏已被插入新控件”。

## 3. 开发工作流（按阶段交付）

### Milestone 0：项目骨架与架构验证

**任务**

1. 建立 extension、native-host、contracts、tests 目录。Milestone 0 使用单个 npm 包；仅在 Host 或共享契约真实需要独立发布时再拆包，不预建空测试项目或完整进程管理框架。
2. 创建 Chrome MV3 manifest 和可打开的 Side Panel，显示静态 Workspace 假数据。
3. 封装 Chrome API 与 Native Messaging 调用接口；提供 Mock 实现以便脱离 Chrome 调试组件。
4. 用最小实验验证本机 Chrome：标签组创建/折叠是否生效、原生垂直标签栏和 Side Panel 是否会挤占空间。Side Panel 左右位置由用户在 Chrome 设置中选择，扩展不能强制设置；Chrome 140+ 可通过 getLayout 读取，较旧版本显示位置未知。
5. 输出《API 兼容性验证记录》：Chrome 版本、结果、截图、未通过项。

**验收**：可在 `chrome://extensions` 开发者模式加载扩展；侧栏可打开；README 包含构建和调试命令；真实 Chrome 能创建并折叠原生标签组。

### Milestone 1：Workspace + Tab Group 闭环

**任务**

1. Workspace CRUD（包括重名允许策略、默认工作区、排序和删除确认）。
2. 添加“将当前标签加入工作区”；支持通过 Side Panel 创建普通 URL 标签。
3. 通过 `chrome.tabs.group` 创建/加入分组，通过 `chrome.tabGroups.update` 设置组名、颜色和折叠状态。
4. 切换 Workspace 时折叠其他 Workspace 的组、展开目标组、激活最近使用标签。
5. 监听标签生命周期并同步侧栏展示；对关闭、跨窗口移动、手工取消分组做到不崩溃。
6. 将持久实体与运行时 `tabId/groupId` 分离，验证 Chrome 重启恢复逻辑。

**验收**：至少 3 个 Workspace、每个包含 3 个真实网站标签；切换不关闭任何标签；退出再打开 Chrome 后工作区定义保留，无大量重复标签。明确在 UI 里标注组折叠的 Chrome 限制，不以“真正隐藏”验收。

### Milestone 2：Native Host 单向连通 + 服务启动

**任务**

1. 实现 Go Native Host，可读取 Chrome 的长度前缀 JSON 请求并返回正确响应；stdout 不混入日志。
2. 编写 Windows 注册脚本，填写真实扩展 ID 与 Host 路径；配套卸载脚本。
3. 先通过受信任的本地配置文件注册一两个测试项目，不着急实现浏览器里的任意命令编辑器。
4. 实现 `APP_STATUS`、`APP_START`、`APP_STOP`（停止功能可在首轮禁用 UI，先做协议）。
5. 启动真实 Vite 示例项目：验证服务未运行时自动启动、服务已运行时复用、超时和端口冲突。
6. Native Host 返回 `ready` 后，在对应工作区新建或聚焦 Chrome 标签。
7. 关闭/重启扩展 Service Worker，再次访问应用时仍能正确识别服务状态。
8. 启动链路开发前，先做短连接 Host 退出与 Chrome 退出后的服务存活实验；同 appId 使用跨 Host 进程互斥。进程身份和未知端口占用的拒绝逻辑须在本阶段完成，不能延至 Milestone 3。尚不能安全停止时 APP_STOP 只返回“不支持”，不提供停止 UI。
9. 增加只读 APP_LIST，侧栏从 Host 已批准目录选择并关联 appId；不要求浏览器编辑命令。就绪检测不能仅用 HTTP 200 判断项目身份，未知实例返回 PORT_CONFLICT。

**验收**：不开终端即可点击某个 Local App 预览；连续点击 5 次只有一个由 Host 管理的服务实例；Host 缺失时显示可操作的安装提示。

### Milestone 3：配置 UX 与可靠性

**任务**

1. 补充可信本地应用注册/编辑流程，Host 校验真实路径、执行程序、URL/健康检查和用户授权。
2. 展示 `stopped/starting/ready/failed/port_conflict` 状态及启动日志摘要。
3. 完善进程身份、PID 复用、Windows 子进程树、Host 重启后的状态恢复。
4. 完善工作区与标签映射的异常修复；基础无障碍、键盘操作与错误可见性随各阶段实现。导入导出为 P1，按实际试用需要增加。
5. 研究是否值得实现 `window-per-workspace` 备选模式；不应影响已有默认体验。

**验收**：真实使用中能增减本地项目，能定位失败原因；工作区切换不误操作其他窗口；安全验证用例全部通过。

## 4. Agent 每个阶段的执行要求

1. **先读文档再动代码**：核对当前代码与 PRD 目标，指出 Chrome API 限制和不一致的设计，不擅自假定不存在的扩展能力。
2. **先定义接口，再开发 UI**：先完成域模型、操作接口、Mock 和边界测试，再实现真实 Chrome API 调用。
3. **每次只完成一个 Milestone**：结束时汇报修改的文件、能运行的命令、测试结果、已知限制；不要一次性生成所有功能却无法验收。
4. **优先修改最少代码**：不引入浏览器内核、复杂数据库、云服务、账号系统，避免与原生 Chrome 标签栏重复实现完整标签渲染。
5. **持续测试**：开发后执行 lint、typecheck、unit tests；Chrome 与 Windows Host 的真实环境测试如果无法自动完成，必须列出需人工执行的具体操作及预期结果。
6. **不得伪造成功**：没有连接 Windows Native Host 时只显示 `host_unavailable`，不能在 Mock 模式误报本地服务已启动。
7. **安全默认关闭**：Native Host 无法识别 appId、路径不合法、调用来源不可信、启动程序未经用户授权时，直接拒绝执行。

## 5. 重点测试清单

### Workspace / 标签

- 用户手工创建、关闭、移动、取消分组标签后，扩展状态一致。
- 在两个 Chrome 普通窗口中切换工作区时，不混淆 windowId / groupId。
- 同名标签页、相同 URL 的多个标签存在时，不依靠 URL 做唯一身份判断。
- Pinned tab、扩展页面、Chrome 自有页面等边界不触发异常。
- 浏览器重启/扩展重载后配置可恢复；若标签关联无法可靠恢复，则提示用户，不盲目批量重开。

### Native Host / 进程

- 未安装 Host、Host manifest 错误、扩展 ID 不匹配。
- 项目目录不存在、`npm.cmd` 不存在、端口已被第三方占用。
- 命令启动后立即退出、输出错误日志、健康 URL 不可用、启动超时。
- 并发多次点击、用户关闭页面、Chrome Service Worker 休眠、Chrome 退出/重新打开。
- 非 Host 启动的同端口进程不能被“停止”操作误杀。
- stdout 协议无脏数据、错误消息遵循约定的错误码。

### 权限/安全

- 普通网站无法调用 Native Messaging Host。
- 任意网页提供的 URL、标题、输入内容不会作为 shell 命令执行。
- 删除 Workspace 不会删除本地项目文件，也不会默认结束进程。
- 未授权的项目路径和可执行程序被拒绝；错误日志不会泄露环境变量和敏感信息。

## 6. 第一条可直接发送给 Coding Agent 的任务提示词

> 请先阅读仓库的 README.md、01-PRD.md、02-ARCHITECTURE.md、03-PROTOCOLS.md、04-AGENT-IMPLEMENTATION.md，以及 UI 参考图片。当前只执行 Milestone 0：搭建 Manifest V3 Chrome 扩展、React Side Panel、Workspace 静态交互和 Chrome Tabs/Tab Groups 适配层，并通过最小实验验证 Chrome 原生垂直标签栏与扩展 Side Panel 的限制。不要开发 Native Host，不要 Fork Chromium，不要伪造任何 Chrome API。完成后运行类型检查和相关测试，输出本机 Chrome 的兼容性验证步骤与预期结果，列出已实现内容、未实现内容和下一阶段建议。

## 7. 官方文档核验入口

- https://developer.chrome.com/docs/extensions/reference/api/sidePanel
- https://developer.chrome.com/docs/extensions/reference/api/tabs
- https://developer.chrome.com/docs/extensions/reference/api/tabGroups
- https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
- https://developer.chrome.com/docs/extensions/get-started/tutorial/service-worker-events
