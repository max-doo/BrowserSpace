# 开发验收记录

日期：2026-11-03。范围：修正后的 Milestone 1–3，以及同一计划内的页面拖放、右键移动、模板、快捷键、导入导出和独立窗口模式。浏览器 UI 保留操作、名称与状态；演示工作区、阶段说明、窗口全量快照与验证面板已移出日常界面。

## 当前交付

| 功能 | 实现 |
|---|---|
| 工作区 | 新建、重命名、颜色、拖动/菜单排序、删除确认，允许重名，至少保留一个 |
| 标签与页面 | 当前标签加入、现存标签选择、原生分组关联、激活、关闭、取消关联、跨工作区移动、拖动排序、网址入口编辑与保存恢复 |
| 工作区切换 | 当前窗口内折叠其他绑定组，展开目标并激活最近使用标签；可选独立窗口 |
| 持久化 | local 保存业务配置，session 保存浏览器会话映射；Worker 重启后重新查询，跨浏览器重启显式重新关联 |
| 本地应用 | 可信设置表单、三种模板、授权、Host 注册/编辑/移除、工作区关联、启动、状态、日志、停止与重启 |
| Windows Host | Go 单文件、Native 帧、调用来源白名单、跨 Gateway 管理器互斥、按应用启动去重、独立管理进程、受控 Job、TCP listener 归属及健康检测 |
| 配置与辅助操作 | 导入导出、自动归类开关、页面右键菜单、快捷键配置、键盘焦点、表单标签、原生 dialog 焦点约束 |
| 安装 | 当前用户注册/卸载脚本，限制本地数据 ACL，可追加开发/生产扩展 ID，二进制按内容哈希目录安装 |

## 自动与本机进程验证

- `npm run check`：ESLint、TypeScript、47 项工作区、页面列表、消息与双向同步测试、Vite 生产构建通过。删除同步覆盖先刷新侧栏再收到删除事件、重复事件、最后一个工作区、多窗口、扩展重载及关闭窗口保护。
- `go test ./...`：协议长度、严格字段、回环地址、未知来源、真实进程启动与停止、创建时间不匹配、配置指纹变化、重复启动、端口冲突、早退、超时、日志摘要脱敏及 manager 重建测试通过。
- Windows Job 生命周期实验：创建带 `KILL_ON_JOB_CLOSE` 与 `BREAKAWAY_OK` 的父 Job，将真实 Native Gateway 放入其中；Gateway 启动独立 manager 后退出并关闭父 Job，服务仍可查询、复用与安全停止。该实验验证所选 Windows 创建方式，不替代真实 Chrome 退出验收。
- 真实 Vite 示例：通过已安装 Host，以 `npm.cmd` 模板启动 `tests/fixtures/local-app`。并发发出 5 次原生协议启动请求，均返回 ready；监听身份受管、HTTP 200、页面内容匹配。停止后状态 stopped、managedByHost=false。测试注册已移除。
- Native Host 已为本机开发扩展 `ccjdkogoahhodehgoalbjabeajnbgmfi` 注册。生产版扩展 ID 不同，需要再次运行安装脚本追加允许来源。
- 开发服务器使用 `localhost:5174`；旧的依赖服务未启动导致注册失败的问题与检查方法保留在 README。
- Manifest 监听回归：曾发现 JSON 配置修改后开发产物仍保留旧权限。现在配置每次读取源文件，并在 manifest 改变时重启开发服务；已通过实际修改/还原源文件验证开发 manifest 随之更新，包含 `nativeMessaging` 与 `contextMenus`。生产 manifest 保持无本机开发脚本权限。

## 浏览器验收待执行

分组双向同步补充：新增浏览器分组自动建工作区，插件新建工作区建立原生组；名称、颜色、组顺序、标签归属与浏览器激活状态同步。原生组删除或取消分组时同步删除对应工作区、固定页面和应用关联；组内最后一个标签关闭也适用。其他窗口仍有同一工作区的分组、跨窗口移动和关闭整个窗口时保留配置，删除最后一个工作区后生成新的空白工作区。浏览器点击验收仍待执行。

用户已确认此前 M0 扩展可以启动；本轮新增功能尚未获得 computer use 授权，未操作真实 Chrome，也未记录新版 UI 的浏览器截图。不能将以下事项记为通过。

1. 在扩展管理页重新加载开发版，确认新增 Native Messaging 与右键菜单权限生效，侧栏可正常读取和修改配置。
2. 建立三个工作区，各加入三个页面；切换、拖动、重命名、排序与取消分组，确认标题、图标和激活同步。另开普通窗口，确认分组模式不影响另一窗口。
3. 删除工作区：默认保留标签；明确勾选关闭后，只关闭已关联标签，不停止本地项目。确认至少保留一个工作区。
4. 保存页面后关闭标签，再显式恢复。测试多个相同 URL，确认未绑定实例不被擅自移动、已有当前工作区入口被复用。
5. 关闭 Worker DevTools，停止 Worker 后继续使用；重载扩展和重启 Chrome 后检查分组自动恢复及重名场景，不自动批量重开页面。
6. 添加一个真实项目，核对目录、程序、参数和地址后勾选授权；测试首次启动、重复点击、停止、重启、日志及错误提示。停止 Chrome 再重开，确认实际 Native 连接生命周期符合 Job 实验结果。
7. 测试导入导出、右键移动、快捷键、自动归类，以及独立窗口模式下的窗口聚焦、页面移动和已有分组隔离。
8. 调窄侧栏、使用键盘操作与 Esc 关闭 dialog；检查长标题、多个工作区、错误消息和表单布局。

## 实现边界

普通扩展不能修改 Chrome 原生标签栏，也不能真正隐藏其他分组标题。跨浏览器重启或扩展重载后不凭标题、URL 或旧 ID 猜测标签归属；这是明确的恢复策略。开发模式 HMR 与打开的 DevTools 会改变 Worker 生命周期，相关正式验收应使用生产构建。

应用必须是持续运行的开发命令；立即另开窗口并退出的启动器不属于可可靠管理的进程根。自定义批处理、远程地址、云同步、账号系统和 Chromium Fork 不在本次实现中。环境变量只覆盖明确授权的键，系统路径键禁止覆盖，数据不进入 Chrome 存储或导出。未托管的现有服务默认按端口冲突处理，不做猜测性接管。

原始项目日志位于当前用户受限目录；UI 只读取尾部并处理常见口令格式，不能承诺识别任意格式的秘密。用户项目不应主动输出敏感凭证。

## 依据

- [Chrome Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)：Gateway 生命周期、来源、帧与 stdout。
- [Chrome Storage](https://developer.chrome.com/docs/extensions/reference/api/storage)：local/session 生命周期。
- [Windows Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)：进程树、Job 名称和句柄生命周期。
- [Windows 进程创建标志](https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags)：breakaway 与无窗口创建。
- [IsProcessInJob](https://learn.microsoft.com/en-us/windows/win32/api/jobapi/nf-jobapi-isprocessinjob)：归属查询要求。
