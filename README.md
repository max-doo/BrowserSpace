# TabSpace

Windows Chrome 工作区扩展。通过独立侧栏管理标签与常用页面，并按需启动本地 Web 应用。

界面的字体、颜色和组件使用规则见 [设计规范](DESIGN.md)。

## 使用

- 顶部切换工作区；“＋”新建，工作区菜单提供编辑、排序和删除。允许重名，以独立 ID 区分。
- “添加页面”可以加入当前标签、选择已打开标签、添加网址，或关联已有原生标签组。
- 页面行可直接激活；悬停显示保存、移动和关闭操作。拖动页面到工作区按钮可跨工作区移动，拖到其他页面行可排序。
- 固定页面与打开的标签显示在同一列表。关闭标签不会删除固定入口；工作区菜单可重新打开所有固定页面。
- “本地应用”右侧“＋”可添加项目或关联已注册应用。点击应用名称启动并打开页面；菜单提供编辑、日志、重启及移除，停止按钮只操作本组件管理的进程。
- 设置提供自动归类、导入导出和快捷键配置。导出只包含工作区、网址和应用 ID，不包含本地启动命令或项目路径。

切换工作区折叠其他已关联标签组，不自动关闭标签。Chrome 的原生分组标题仍会显示，扩展无法嵌入或改写原生垂直标签栏。

## 分组双向同步

新建工作区会创建对应的 Chrome 标签组，初始包含一个空白页；浏览器中新建分组会自动生成对应工作区。已有但未关联的分组会自动恢复关联，无法确定归属时创建独立工作区。

已关联的工作区与分组同步名称、颜色、组顺序和标签归属。在浏览器中激活组内标签，侧栏会选中对应工作区。同一工作区在多个窗口的组同步名称和颜色；顺序按操作所在窗口同步，其他未出现在该窗口的工作区保留相对位置。

在浏览器中删除或取消分组后，侧栏同步删除对应工作区及其固定页面、应用关联；关闭组内最后一个标签导致分组自动消失时也按此规则处理，不删除本地项目或停止应用服务。同一工作区在其他窗口仍有分组时保留工作区；跨窗口移动分组、关闭整个窗口保留配置。删除最后一个工作区后会生成新的空白工作区。插件中删除工作区仍需确认，默认保留标签。跨浏览器重启与扩展重载后的自动恢复规则见下文。

## 本地开发

需要 Node.js 22.x（至少 22.12）或 24+、npm；构建本地组件需要 Go 1.25+。本轮在 Windows、Node.js 24.22.2、Go 1.27.0 上验证。

```powershell
cd D:\Project\workspace-extension
npm ci
npm run check
npm run build:host
npm run test:host
```

真实扩展与热更新：

```powershell
npm run dev:extension
```

保持终端运行，在 `chrome://extensions` 开启开发者模式，加载 `D:\Project\workspace-extension\dist\extension-dev`，点击工具栏图标打开侧栏。开发服务器使用固定的 `localhost:5174`。修改 React/CSS 时热更新；后台或 manifest 修改可能重载整个扩展并清空临时会话数据。

侧栏内部右键“检查”可调试 UI；扩展卡片中的 Service Worker 检查链接用于调试后台。检查 Worker 会使其保持活跃，生命周期验收应使用生产构建并关闭 DevTools。

如果出现 `Service worker registration failed. Status code: 3` 和脚本获取失败，先运行 `npm run dev:extension`，确认 5174 服务就绪，再在扩展管理页重新加载。普通网页预览 `npm run dev` 不提供开发扩展所需的后台服务。

只预览界面：

```powershell
npm run dev
```

打开 `http://127.0.0.1:5173/sidepanel.html`。预览不操作 Chrome、不启动本地应用。端口占用时可用 `npm run dev -- --port 5179`。

生产扩展：运行 `npm run build`，加载 `dist/extension`。生产版无需开发服务器；不同加载目录有不同扩展 ID 和存储，调试时请禁用另一份。

## 安装本地组件

先在扩展管理页复制实际扩展 ID，再执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\installers\windows\install.ps1 -ExtensionId 你的32位扩展ID
```

安装器构建 Go 程序，将组件安装到当前用户的 `%LOCALAPPDATA%\TabSpace`（兼容旧路径 `%LOCALAPPDATA%\WorkspaceLocalApps`），限制数据目录 ACL，并写入当前用户的 Native Messaging 注册项。支持为开发版和生产版分别追加扩展 ID。安装后重新打开扩展；缺失组件时，设置中也提供带当前 ID 的安装命令。

本地应用的名称、目录、可执行程序、参数、地址与授权由 Host 保存。访问地址可以留空：启动后 Host 从当前启动日志中识别本机 HTTP(S) 地址，确认监听进程属于该应用且健康检查通过后保存实际地址。日志没有输出可识别地址时，请查看日志并手动填写地址；自定义健康检查地址仍可单独配置。参数使用 JSON 字符串数组，例如 `["run","dev"]`。Vite、Next.js、FastAPI 提供模板。`npm.cmd` 会转换为同目录的 `node.exe` 与 npm CLI 调用，不把参数拼接给 cmd.exe；其他自定义批处理不支持，请使用 `.exe`。项目命令需要保持前台运行；不要使用会立即退出的“另开终端/后台启动”命令。

访问与健康检查仅允许回环 HTTP(S) 地址，不跟随重定向。服务身份由监听 PID 的 Windows Job 归属确认，不凭 HTTP 200 复用未知进程。未知端口返回冲突；启动超时只回收本次创建、已验证归属的 Job。

“启动选项”中的环境变量采用 JSON 对象，只有明确列出并随项目授权的变量会覆盖子进程环境；PATH、COMSPEC 等系统路径变量禁止覆盖。值仅保存在本机受限 Host 配置中，不进入扩展持久存储或导出。侧栏日志会遮盖已配置的非短环境变量值。

本地组件采用短连接 Native Gateway 和独立管理进程。应用的 PID、创建时间、可执行路径和随机命名 Job 用于恢复与停止。关闭 Chrome、侧栏或 Native Gateway 不主动停止项目。停止是整个 Job 的强制结束，应用修改应自行保存。日志原文件保存在本机受限目录，侧栏只返回尾部摘要，并遮盖常见 Token/口令格式；不要将敏感值写入开发日志。

卸载连接：

```powershell
powershell -ExecutionPolicy Bypass -File .\installers\windows\uninstall.ps1
```

卸载取消注册，保留项目文件、本地配置和已经启动的服务。

## 恢复与边界

工作区、固定页面与应用关联存入 `chrome.storage.local`；运行时映射存入 `chrome.storage.session`，并在本地保存分组 ID、部分标签 ID 和网址与工作区的对应快照。扩展重载后优先用同一浏览器会话的 ID 及标签信息恢复关联；浏览器启动时使旧 ID 失效，优先按唯一的页面网址集合匹配，其次按唯一的名称和颜色匹配。这些线索不能证明身份，因此匹配仍可能出错；有歧义或没有匹配时，为浏览器分组创建独立工作区并保留原工作区，可能出现同名工作区。扩展不会自动批量重开页面。

删除工作区默认取消分组并保留标签；只有勾选“同时关闭关联标签”才会关闭所有窗口中已关联的页面。不删除本地项目，不停止应用服务。固定标签须先取消固定才能分组；无痕窗口和扩展页面不纳入管理。

## 结构与验证

```text
apps/extension/       Manifest、后台工作区服务、React 侧栏
apps/native-host/     Go Gateway、管理进程、Windows Job 与健康检测
packages/contracts/  数据模型与消息校验
installers/windows/  当前用户安装与卸载
 tests/              工作区测试与真实 Vite 测试项目
 dist/extension/     生产扩展
 dist/extension-dev/ 热更新开发扩展
 dist/native-host/   Go 构建产物
```

自动验证与真实浏览器验收分别记录于 [开发验收记录](docs/development-validation.md)。产品与设计边界见 [PRD](01-PRD.md)、[架构](02-ARCHITECTURE.md)、[协议](03-PROTOCOLS.md) 和 [开发任务书](04-AGENT-IMPLEMENTATION.md)。
