# Milestone 0 API 兼容性验证

日期：2026-11-03。本文保留 M0 的历史验证流程。用户之后已确认 M0 可正常启动；当前版本新增功能与待验收项以 [开发验收记录](development-validation.md) 为准，日常 UI 已移除 M0 验证面板。

## 环境

- Windows 本机 Chrome 可执行文件：`C:\Program Files\Google\Chrome\Application\chrome.exe`。
- 文件版本信息：`156.0.8078.76`。仅由磁盘文件读取，不据此断言正在运行的 Chrome 版本或发布通道。
- Node.js：24.22.2；npm：11.19.1。
- 扩展最低声明版本：Chrome 116。`getLayout` 是可选能力，Chrome 140 以前显示位置未知。

## 已验证与待验证

| 项目 | 验证方式 | 状态 |
|---|---|---|
| TypeScript、ESLint、业务边界测试、Vite 生产打包 | npm run check | 通过；2 个文件、12 项测试通过 |
| 开发预览页面、TSX 模块与共享契约 | 本地 HTTP 请求 | 均返回 200；不代表浏览器渲染通过 |
| CRXJS 开发扩展、React Fast Refresh、CSS HMR | 检查生成文件、请求模块并连接 HMR WebSocket 后临时修改/还原 CSS | 开发 manifest 已生成、组件刷新边界存在、收到 CSS update 事件；尚未在真实 Chrome 中加载 |
| 标签验证仅修改新建组、清理保留导航页/其他窗口 | 单元测试中的 Chrome API 替身 | 已覆盖；不能代替实机 |
| Side Panel 点击工具栏图标可打开 | 加载扩展后实际点击 | 待执行 |
| 真实标签组创建/折叠/激活 | 侧栏“验证 Chrome 能力” | 待执行 |
| 垂直标签栏与侧栏占用宽度、左/右侧偏好 | 真实窗口观察与截图 | 待执行 |
| Service Worker 重新启动后验证页清理 | 停止 Worker 后清理 | 待执行 |

## Chrome 手动验收步骤

1. 在项目目录运行 `npm ci` 和 `npm run check`，打开 `chrome://extensions`，开启开发者模式，选择“加载已解压的扩展程序”，指定 `D:\Project\workspace-extension\dist\extension`。
2. 固定扩展图标并点击。预期出现独立 BrowserSpace 侧栏，底部标为“扩展模式”，本地组件为“未接入”。扩展管理页应没有 Worker 或资源加载错误。
3. 切换“开发 / 研究 / 日常”。预期只切换演示界面，真实标签不被关闭、重分组或重新打开。标签列表明确标为当前窗口快照，不冒充工作区归属。
4. 展开“验证 Chrome 能力”，点击“创建验证标签”。预期创建两个空白页、两个新组：A 折叠、B 展开，B 页面激活；侧栏三个检查均通过。原有组不被折叠或改名。
5. 点击“清理验证标签”。预期只清理上一步的空白页；如果手动把其中一个验证页导航到网页，该页保留。可重复验证，不堆积旧空白验证页。
6. 在第二个普通窗口打开侧栏并验证。预期操作仅影响该窗口。第一个窗口的分组和页面保留。
7. 在扩展管理页停止 Service Worker（不要重新加载扩展；重载会清空 session），再从侧栏点击“清理验证标签”。预期 Worker 被唤醒，并能找回本次浏览器会话内的验证页。
8. 在 Chrome 的外观设置中切换侧栏左右位置，点击“刷新标签列表”读取位置（旧版 Chrome 为未知）。开启原生垂直标签栏，观察两套侧栏占用空间。预期扩展不嵌入原生标签栏，其他折叠组仍有组标题。
9. 调窄侧栏，以键盘 Tab/Shift+Tab 操作。预期按钮焦点可见、文字不导致横向滚动、错误与加载状态可读。保存 Chrome 版本和截图，补充本记录中的待验证项。

未记录真实 Chrome 截图，也未报告 Native Host 或工作区持久化通过；这些能力尚未交付。

## 热更新调试

`npm run dev:extension` 生成 `dist/extension-dev`，并在 `localhost:5174` 提供开发服务。加载该目录后，可在真实侧栏中调试 Chrome API；组件与 CSS 热更新，后台更新可能触发整扩展重载。详细操作见 README 的“构建与调试”。

开发 HMR 连接及 Worker DevTools 可能影响 Worker 生命周期。验证自然休眠、Chrome 重启或 session 恢复时，使用 `npm run build` 的生产产物，并关闭 Worker DevTools。

调试方法依据：[CRXJS](https://github.com/crxjs/chrome-extension-tools)、[React Fast Refresh 插件](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react)、[Chrome 调试指南](https://developer.chrome.com/docs/extensions/get-started/tutorial/debug)。
