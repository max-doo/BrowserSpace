# BrowserSpace - Your browser workspace, always by your side 上架 Chrome 应用商店 SOP

> 适用版本：0.1.0  
> 编写日期：2026-11-04  
> 说明：本文按 Chrome Web Store 当前官方文档与仪表盘流程整理。政策与界面会变化，提交前请以开发者仪表盘中的实际字段和政策页面为准。

---

## 0. 先看结论

BrowserSpace - Your browser workspace, always by your side 可以上架。以下 5 项是上架前必须确认的问题；截至 2026-11-04，隐私说明、语言包、图标与名称已完成，商店素材与账号仍待办：

1. **名称已定稿**：最终名称为 `BrowserSpace - Your browser workspace, always by your side`。商店里已有至少 5 个 TabSpace 系列扩展，其中 “TabSpace – Workspace Manager” 与本名称较为接近；manifest `name` 上传后不能在仪表盘里改，提交前建议再做一次商标与商店搜索。
2. **隐私政策**：扩展读取标签页 URL、标题、图标，并搜索浏览历史。即使数据只留在本机，Chrome Web Store 也要求公开隐私政策，并在仪表盘填写数据处理声明。仓库内已加入内置政策页，仍需替换占位符并托管到公开 URL。
3. **应用内隐私披露与同意**：使用浏览活动属于 Limited Use 的重点监管范围，商店页面和扩展界面都要有显著说明。已实现一次性首次说明卡，点击“开始使用”后不再打扰。
4. **history 权限已决定保留**：历史搜索是搜索体验的一部分，继续保持必需权限，不增加运行时权限请求；通过首次说明卡和隐私政策披露用途。
5. **单一用途边界**：标签工作区 + 启动本地应用，可能被审核视为两个不相关功能。需要在文案中说明二者同属“工作区资源管理”，并保留“本地应用为可选增强”的降级路径。

预计投入：

| 阶段 | 时间 |
| --- | --- |
| 代码与合规改造 | 1–3 天 |
| 隐私政策、商店文案、截图 | 1 天 |
| 账号注册与付款 | 0.5 天 |
| 首次审核 | 通常几天，可能 1–3 周 |
| 被拒后修正重提 | 每次 1–3 天 + 重新审核 |

费用：**$5 一次性注册费**（以仪表盘显示为准，通常不退）。

---

## 1. 上架前改造清单

### 1.1 名称与商标

最终名称：**`BrowserSpace - Your browser workspace, always by your side`**（中间为 en dash，manifest、商店名称与隐私政策需逐字一致）。

商店中已有的相近名称：

- `TabSpace – Workspace Manager`
- `TabSpace - Split Tab Manager`
- `TabSpace`（Jacky Zhao）
- `TabSpace`（Matthew Radford）
- `Tabspace`

注意：

- 名称已在上传前定稿；manifest 元数据上传后不能在仪表盘修改。
- 与 `TabSpace – Workspace Manager` 仍有一定相似度。正式提交前建议再做一次商标库与商店搜索，确认没有新的冲突。
- 同时检查域名、GitHub 组织名；不要求注册域名，但名称不能侵犯他人商标。

### 1.2 Manifest 元数据

当前 manifest：

```json
{
  "name": "BrowserSpace - Your browser workspace, always by your side",
  "description": "__MSG_appDescription__",
  "version": "0.1.0",
  "default_locale": "en",
  "minimum_chrome_version": "116"
}
```

要求与建议：

- `name`、`version`、`icons`、`description` 必填。
- `description` 不超过 **132 个字符**；中英文描述均已控制在限制内。
- `version` 为 1–4 段数字，每段 0–65535；`0.1.0` 合法。每次上传必须比上一版高。
- **首次公开上架建议改为 `1.0.0`**。`0.1.x` 会显得是早期版本；若确实想以早期版本发布，商店文案不要写 “正式版”。
- 仓库已加入 `_locales`：
  - `default_locale: "en"`
  - `apps/extension/public/_locales/en/messages.json`
  - `apps/extension/public/_locales/zh_CN/messages.json`
  - `description`、`commands.*.description`、`action.default_title` 使用 `__MSG_*__`
- `name` 已定稿为 `BrowserSpace - Your browser workspace, always by your side`；名称上传后不能在仪表盘修改。
- 当前界面已有中英文，商店资料也建议提供英文，方便全球审核员理解。
- 删除 manifest 中的注释；上传报 “Cannot parse the manifest” 时先检查这一点。

### 1.3 权限最小化

当前权限与用途：

| 权限 | 当前用途 | 上架建议 |
| --- | --- | --- |
| `tabs` | 读取标签 URL、标题、图标；创建、移动、关闭、聚焦标签 | 核心权限，保留并在 Privacy 页说明 |
| `tabGroups` | 创建、查询、更新、删除原生标签组 | 核心权限，保留 |
| `storage` | 本地保存工作区、固定页、应用关联、设置；会话映射 | 核心权限，保留 |
| `sidePanel` | 侧栏主界面 | 核心权限，保留 |
| `nativeMessaging` | 与本机可选 helper 通信，启动/停止本地应用 | 敏感权限，保留但必须说明“可选、核心功能不依赖它” |
| `contextMenus` | 右键菜单添加/移动标签 | 保留，说明用途 |
| `favicon` | 使用 Chrome favicon API 显示站点图标 | 保留 |
| `history` | 搜索框查询浏览历史 | **保留为必需权限**（产品决定）。不增加运行时权限请求，但必须在首次说明、隐私政策、商店描述和 Privacy 页写清用途 |
| `sessions` | 查询最近关闭的会话，恢复原生标签组 | 保留，说明只在用户点击恢复时使用 |
| `host_permissions` | 仅 localhost / 127.0.0.1 / [::1] | 已经足够窄，保留；不要扩大到 `<all_urls>` |

建议动作：

- `history` 已按产品决定保留为必需权限，不做 `optional_permissions` 改造，也不增加运行时权限请求。
- 在首次隐私说明、隐私政策、商店描述、Privacy 页四处保持一致：历史仅在本机查询，结果不上传。
- 不要为了“以后可能用到”保留任何权限；审核会检查每个权限是否被实际使用。
- `nativeMessaging` 会让用户看到 “Communicate with cooperating native applications” 警告；`tabs` 会触发 “Read your browsing history” 警告。商店描述里要主动解释。

### 1.4 单一用途

Chrome Web Store 要求扩展有“单一、狭窄、容易理解”的用途，禁止把不相关功能打包在一起。

当前功能可以这样收口：

> 将浏览器标签页组织成可保存、切换、关闭和恢复的工作区，并在工作区中管理用户添加的固定页面和本地应用入口。

风险点：

- “启动/停止本地开发应用”可能被审核认为与标签管理无关。
- 缓解方式：
  1. 文案中把本地应用定义为“工作区资源”的一种，而不是独立的进程管理器。
  2. 确保不安装本地 helper 时，工作区核心功能完全可用，且错误提示不阻断使用。
  3. 如果首次审核因单一用途被拒，最稳妥的退路是把本地应用拆成第二个扩展，或暂时从商店版本移除 `nativeMessaging` 与本地应用 UI。
- 不要在同一扩展里加入与工作区无关的下载器、广告、新闻、AI 聊天等功能。

### 1.5 隐私政策与应用内披露

这是当前最需要补的部分。

Chrome Web Store 的要求：

- 只要扩展**处理**任何用户数据，就必须提供公开、准确、最新的隐私政策；只在本地处理也算。
- 隐私政策必须能从开发者仪表盘的指定字段访问。
- 隐私政策必须说明：收集/使用/共享哪些数据、用途、共享对象、保留与删除方式、联系方式。
- 必须包含 Limited Use 声明。
- 如果扩展在界面中处理浏览活动，必须在界面中显著说明并获得用户 affirmative consent，不能只在商店页面或隐私政策里写。

当前实现（已完成）：

1. **一次性首次说明卡**：扩展首次打开侧栏时显示“关于你的数据”，说明：
   - 读取标签页 URL、标题、图标，用于工作区展示与恢复。
   - 搜索框会查询当前 Chrome 配置中的浏览历史，结果只在本机显示。
   - 工作区、固定页、设置保存在 `chrome.storage.local` / `chrome.storage.session`。
   - 不向开发者服务器或第三方发送浏览数据。
   - 本地应用功能需要用户单独安装 Windows helper；helper 只在本机通信。
   - 提供隐私政策链接和唯一的“开始使用”按钮。
   - 点击后写入 `localStorage` 的 `browserspace-privacy-ack-v1`，以后不再出现；不申请任何额外权限。
2. **设置页隐私入口**：设置中新增“隐私”分区，可随时重新打开隐私政策。
3. **内置隐私政策页**：`apps/extension/public/privacy.html`，中英文双语，包含 Limited Use 声明；构建后位于扩展根目录，可通过 `chrome.runtime.getURL("privacy.html")` 打开。
4. **公开托管仍需完成**：
   - 替换政策页中的 `[开发者名称]`、`[联系邮箱]`、`[生效日期]`。
   - 把同一份内容托管到公开 URL，建议 GitHub Pages：`https://<你的账号>.github.io/<仓库>/privacy.html`。
   - 不要用需要登录、会失效或只在中国大陆可访问的地址。
   - 在 GitHub 仓库首页或产品主页放隐私政策链接，确保“项目主页或一次点击内”可以访问。

隐私政策模板见附录 A。

### 1.6 本地应用与 Native Host 边界

商店上传的 ZIP 只能包含浏览器扩展本身，不能包含 `.exe`、安装器或本地 helper。

当前实现需要保留以下边界：

- `nativeMessaging` 只与本机 `dev.workspace.local_host` 通信。
- 应用路径、可执行文件、参数、环境变量只保存在本机 helper 配置中，不进入扩展存储、不进入导出文件、不上传。
- 未安装 helper 时，扩展核心功能可用；本地应用相关操作显示清晰的“未连接”提示。
- 商店条目中说明：本地应用功能仅支持 Windows，需要从独立发布页下载 helper。
- 商店审核员通常不会安装 helper，因此**测试说明必须写清核心功能不需要 helper**。
- 发布后商店会分配新的扩展 ID，`installers/windows/install.ps1` 需要用商店 ID 重新注册；安装器支持追加多个 ID，但文档要更新。

### 1.7 代码与远程代码

- Manifest V3 禁止远程托管代码；当前代码全部打包，符合要求。
- 允许压缩/混淆变量名（minify），但禁止混淆代码或隐藏功能。Vite 生产构建的压缩可以接受。
- 建议保持源码公开或至少可读；审核遇到难以阅读的代码会延长审核。
- 确认没有 `eval`、动态 `new Function`、远程脚本注入。
- 当前 CSP 为 `script-src 'self'`，保持即可。
- 不要在扩展中加载远程页面作为 UI；打开 localhost 预览页是用户主动行为，不属于远程代码执行。

### 1.8 图标与截图

商店素材要求：

| 素材 | 要求 | 当前状态 |
| --- | --- | --- |
| 商店图标 | 128×128 PNG；建议 96×96 图形 + 每边 16px 透明留白 | **已修复**：非透明区域 `x=16..111`、`y=21..106`，四周至少 16px |
| 截图 | 至少 1 张，最多 5 张；推荐 1280×800，也接受 640×400；PNG/JPEG；满幅、方角、无边框 | 需要制作 |
| 小促销图 | 440×280，可选但建议提供 | 需要制作 |
| 大型促销图 | 1400×560，可选，用于 marquee 位 | 可选 |
| 视频 | 可选，YouTube 链接 | 可选 |

图标现状：

- 当前 `icon-128.png` 已把原图形缩到 96×96，居中放进 128×128 透明画布，四周至少 16px。
- 16/32/48 工具栏图标保持满幅，未加留白，避免工具栏显示过小。
- 发布前在浅色和深色背景上各检查一次；不要加外边框和大阴影。

截图建议拍 4–5 张：

1. 侧栏工作区列表：多个工作区、固定页面、打开中的标签。
2. 搜索：标签 + 固定页 + 工作区结果。
3. 关闭工作区后的“待恢复”状态。
4. 本地应用：关联到工作区、运行状态、日志入口。
5. 设置/中英文界面（可选）。

注意：

- 截图里不要出现真实个人 URL、Token、公司内部项目名。
- 用演示数据；中文和英文 listing 可以分别上传对应语言截图。
- 截图必须展示真实 UI，不要用合成图夸大功能。

### 1.9 版本与构建

- 每次上传版本号必须递增。
- 构建必须可重复：`npm ci` → `npm run check` → `npm run build`。
- `dist/extension` 中不应有：
  - 开发服务器 CSP（`http://localhost:5174`）
  - source map（Vite 默认不生成）
  - `.env`、测试数据、内部文档
- `icon-512.png`、`icon-cropped.png` 已移到 `apps/extension/design/`，不再进入 `dist/extension`，包体保持干净。
- 包体上限 2GB，当前远低于限制。

---

## 2. 注册开发者账号

### 2.1 准备

- 一个专用 Google 账号；不要用个人主账号，避免后续无法转移。
- 该账号必须开启 **两步验证（2SV）**，否则不能发布或更新。
- 准备一张可用于 Google Payments 的银行卡；账单地址国家/地区要与付款资料一致。
- 准备公开的开发者名称、联系邮箱、支持邮箱。

### 2.2 注册步骤

1. 打开 <https://chrome.google.com/webstore/devconsole>。
2. 使用 Google 账号登录。
3. 接受开发者协议与政策。
4. 支付 **$5 一次性注册费**。
5. 填写开发者名称、联系邮箱；验证邮箱。
6. 完成 **Trader / Non-Trader** 声明（欧盟 DSA 要求）。
7. 在账号设置中确认两步验证已开启。

### 2.3 中国开发者注意事项

- 官方注册页的支持地区列表包含 **China**，中国大陆可以注册。
- 付款资料的国家/地区**创建后不能直接修改**；如果现有付款资料国家不对，需要新建一个对应国家的付款资料。
- 部分国内银行卡可能被 Google Payments 拒绝；准备可用的双币/全币种信用卡，或使用与付款资料国家一致的卡。
- 商店“分发地区”与“开发者注册地区”是两件事：分发列表包含中国，不代表付款一定成功。
- 如果付款资料国家与实际不符，不要伪造地址；这会影响后续 Trader 验证和账号安全。

### 2.4 Trader / Non-Trader 怎么选

- **Trader**：以商业/职业目的发布，例如公司产品、收费、订阅、商业推广。选择后，法定名称、地址、联系方式可能对用户公开。
- **Non-Trader**：个人、非商业目的发布。欧盟用户会看到“消费者保护权利不适用”的提示。
- 免费、无商业化、个人项目通常可选 Non-Trader；但如果你以公司身份运营、收费或做商业推广，应选 Trader。
- 这是法律声明，不确定时咨询专业人士；不要为了隐藏信息而误报，可能导致下架。

### 2.5 新账号限制

新发布者初始最多 **2 个已发布扩展**；需要更多可在仪表盘申请提高限额。当前只上架一个，不受影响。

---

## 3. 构建与打包

### 3.1 构建

```bash
npm ci
npm run check
npm run build
```

`npm run check` 会执行 ESLint、TypeScript、全部测试和生产构建。当前基线为 7 个测试文件、116 项测试，全部通过。

### 3.2 检查产物

```bash
ls dist/extension
cat dist/extension/manifest.json
```

确认：

- `manifest.json` 在 ZIP 根目录，不在子目录。
- `name`、`version`、`description` 是最终版本。
- 权限列表与 Privacy 页声明一致。
- `background.service_worker` 指向构建后的文件。
- 没有开发用 CSP。
- 没有 `key` 字段（商店会分配 ID）。
- 图标文件存在。

### 3.3 打 ZIP

Windows PowerShell：

```powershell
Compress-Archive -Path "dist/extension/*" -DestinationPath "dist/BrowserSpace-0.1.0.zip" -Force
```

注意：

- 压缩的是 `dist/extension` 里的**内容**，不是 `extension` 文件夹本身。
- 解压后第一层应直接看到 `manifest.json`。
- 文件名建议包含版本号，便于归档。
- 上传前记录 SHA256，便于确认线上包与本地一致。

---

## 4. 创建商店条目

1. 登录开发者仪表盘。
2. 点击 **Add new item**。
3. 选择 ZIP，点击 **Upload**。
4. 上传成功后进入条目详情页。
5. 依次完成左侧标签页：
   - **Package**：确认包信息；manifest 元数据不能在这里改。
   - **Store listing**：商店展示内容。
   - **Privacy**：单一用途、权限说明、数据使用。
   - **Distribution**：免费/付费、可见性、地区、Trader 声明。
   - **Test instructions**：审核测试说明（需要时填写）。
6. 点击 **Submit for review**。

上传后如果发现包有问题：

- 审核开始前可以重新上传新版本。
- 审核中可以在仪表盘点 **Cancel review**，上传修正包后重新提交。
- 每次重新上传都要提高版本号。

---

## 5. 填写商店资料

### 5.1 字段与限制

| 字段 | 说明 | 建议 |
| --- | --- | --- |
| Item name | 来自 manifest，上传后不可在仪表盘改 | 已定稿：`BrowserSpace - Your browser workspace, always by your side` |
| Summary | 约 132 字符，来自 manifest description | 写清“工作区 + 本地应用 + 本地存储” |
| Detailed description | 上限约 16,000 字符（以仪表盘为准） | 用附录 B 的中英文文案 |
| Category | 建议 `Productivity` | 不要选多个不相关分类 |
| Language | 默认语言 + 翻译 | 至少中文（简体）+ English |
| Screenshots | 1–5 张，1280×800 或 640×400 | 4–5 张真实 UI |
| Small promo tile | 440×280 | 建议提供 |
| Marquee | 1400×560 | 可选 |
| Video | YouTube 链接 | 可选，30–60 秒演示更好 |
| Homepage URL | 产品主页 | GitHub Pages 或仓库首页 |
| Support URL | 支持页面 | GitHub Issues 或邮箱页面 |
| Privacy policy URL | 必填 | 公开可访问，含 Limited Use 声明 |

### 5.2 商店文案（可直接改）

**中文名称**

> BrowserSpace - Your browser workspace, always by your side

**中文摘要（≤132 字符）**

> 把标签页保存为工作区，一键切换、关闭与恢复，并可关联本地开发应用；数据仅保存在本机。

**中文详细描述**

> BrowserSpace 把标签页变成可保存、可切换的工作区。
>
> • 工作区：把一组标签保存为工作区，随时切换、关闭和恢复。
> • 固定页面：固定常用页面，关闭后再次点击即可打开。
> • 本地应用：把本机开发项目加入工作区，启动、停止、查看日志（需单独安装 Windows 本地组件）。
> • 搜索：同时搜索已打开标签、固定页面和工作区；可选择搜索当前 Chrome 配置中的浏览历史。
> • 中英文界面，数据仅保存在本机。
>
> 隐私：BrowserSpace 在本机处理标签页 URL、标题和图标，用于工作区展示与恢复；搜索历史只在本机查询和显示。我们不出售、不向开发者服务器或第三方传输你的浏览数据。工作区与设置保存在 chrome.storage 本地。可选的本地组件只在你主动启动应用时与本机通信。
>
> 要求：Chrome 116+。本地应用功能仅支持 Windows，需要从发布页单独安装本地组件。

**English name**

> BrowserSpace - Your browser workspace, always by your side

**English summary (≤132 chars)**

> Save tabs as workspaces, switch, close and restore them, and link local dev apps. Data stays on your device.

**English detailed description**

> BrowserSpace turns tabs into persistent workspaces.
>
> • Workspaces: save a set of tabs and switch, close, or restore them at any time.
> • Pinned pages: keep frequently used pages one click away.
> • Local apps: link local development projects to a workspace and start, stop, or inspect them (requires a separate Windows helper).
> • Search: search open tabs, pinned pages, and workspaces; optionally include browser history in the current Chrome profile.
> • Chinese and English UI. All data stays on your device.
>
> Privacy: BrowserSpace processes tab URLs, titles, and favicons locally to display and restore workspaces. History search runs only on your device. We do not sell your data or send browsing data to the developer or third parties. Workspaces and settings are stored locally in chrome.storage. The optional local helper communicates only with your machine when you start an app.
>
> Requires Chrome 116+. Local app features are Windows-only and require the separate helper from our release page.

注意：不要写 “我们不收集任何数据”。更准确的表述是“只在本机处理，不传输、不出售”，并与 Privacy 页勾选的数据类型保持一致。

---

## 6. 填写 Privacy 页

### 6.1 Single purpose

中文：

> BrowserSpace 的唯一用途是把浏览器标签页组织成可保存、切换、关闭和恢复的工作区，并在工作区中管理用户添加的固定页面和本地应用入口。

English：

> BrowserSpace's single purpose is to organize browser tabs into persistent workspaces that can be saved, switched, closed, and restored, with pinned pages and optional local app entries managed inside each workspace.

### 6.2 Permission justifications

逐项粘贴，按实际用途微调：

| 权限 | 英文说明 |
| --- | --- |
| `tabs` | Read tab titles, URLs, and favicons, and create, move, close, or focus tabs so users can save, switch, and restore workspaces. |
| `tabGroups` | Create, query, update, and remove Chrome tab groups that represent workspaces. |
| `storage` | Store workspaces, pinned pages, app links, and settings locally in chrome.storage; runtime tab mappings use chrome.storage.session. |
| `sidePanel` | Display the extension's main workspace UI in Chrome's side panel. |
| `nativeMessaging` | Communicate with an optional user-installed local helper to start, stop, and monitor local development apps that the user explicitly registers. Core tab workspace features work without it. |
| `contextMenus` | Add right-click actions to add or move the current tab to a workspace. |
| `favicon` | Use Chrome's favicon API to display site icons in the workspace list. |
| `history` | Search the user's browser history only when they type in the extension's search box, to show matching pages. Results stay on the device. |
| `sessions` | Read recently closed sessions to restore a tab group the user closed, only after the user clicks a saved page. |
| Host permission | Access only loopback addresses (localhost, 127.0.0.1, [::1]) to fetch site icons and check the status of local apps the user registered. |

中文版（如果仪表盘支持中文备注）：

> `tabs`：读取标签页标题、URL 和图标，并创建、移动、关闭或聚焦标签页，用于保存、切换和恢复工作区。  
> `tabGroups`：创建、查询、更新和删除代表工作区的 Chrome 原生标签组。  
> `storage`：在本地保存工作区、固定页面、应用关联和设置；运行时映射使用 session storage。  
> `sidePanel`：在 Chrome 侧栏显示扩展主界面。  
> `nativeMessaging`：与用户自行安装的可选本地组件通信，用于启动、停止和查看本地开发应用；不安装时核心标签工作区功能仍可用。  
> `contextMenus`：提供右键菜单，把当前标签加入或移动到工作区。  
> `favicon`：使用 Chrome favicon API 显示站点图标。  
> `history`：仅在用户于搜索框输入时查询当前 Chrome 配置中的浏览历史并显示匹配页面，结果不离开本机。  
> `sessions`：仅在用户点击已保存页面后，读取最近关闭的会话以恢复标签组。  
> Host permission：仅访问 localhost、127.0.0.1、[::1] 回环地址，用于获取站点图标和检查用户注册的本地应用状态。

### 6.3 Remote code

选择：

> No, I am not using remote code.

当前扩展没有远程脚本、`eval` 或动态代码加载，符合 MV3。

### 6.4 Data usage

按实际行为勾选：

- **Web history**：读取标签页 URL、标题、图标；搜索框查询当前 Chrome 配置中的浏览历史。必须勾选。
- **Website content**：当前不读取页面正文，不勾选；如果以后加入内容脚本抓取页面内容，必须补勾。
- **User activity**：当前不采集鼠标、滚动、键盘行为，不勾选。
- **Personally identifiable information**：没有账号体系，不主动收集；用户自己命名的工作区可能含个人信息，但只存本机。按仪表盘问题如实回答。
- **Location / Financial / Health / Authentication / Personal communications**：不涉及。

数据使用说明建议：

> BrowserSpace reads tab URLs, titles, and favicons to build workspace lists. History is queried only for on-device search. All data stays in chrome.storage on the user's device and is never sent to the developer or third parties. The optional local helper runs on the user's machine.

### 6.5 Limited Use 认证

逐项确认：

- 不出售用户数据。
- 不向广告平台、数据经纪商或信息转售商传输用户数据。
- 不将用户数据用于个性化广告。
- 不将用户数据用于信用评估或借贷。
- 只将数据用于已披露的单一用途。
- 隐私政策中包含 Limited Use 声明。

---

## 7. Distribution 与测试说明

### 7.1 Distribution

- **付费/免费**：Free。
- **可见性**：
  - Public：公开上架。
  - Unlisted：只有拿到链接的人能安装，适合内测。
  - Private：仅指定测试者，适合上线前验收。
- **地区**：All regions；如有需要可排除特定地区。
- **Trader 声明**：按 2.4 完成。
- **自动发布**：提交时可选择审核通过后自动发布；也可以选择暂缓发布，审核通过后 30 天内手动发布，否则回到草稿并需要重新审核。

### 7.2 Test instructions（建议直接粘贴）

> BrowserSpace has no account or login. To test the core features:
>
> 1. Open the side panel from the toolbar.
> 2. Create a workspace and add a few pages from the current window.
> 3. Switch between workspaces, close a workspace, then click a saved page to restore it.
> 4. Use the search box to search open tabs, pinned pages, and workspaces.
>
> The optional local app feature requires a separate Windows helper that is not part of the store package and is not needed to test the core extension. All tab workspace features work without it. The extension does not use remote code.

如果审核员需要看本地应用界面，可以附一段 30–60 秒的 YouTube 演示视频，避免要求他们安装 Windows helper。

---

## 8. 提交审核

1. 确认所有标签页完成，没有 “Missing” 或 “Not provided” 提示。
2. 点击 **Submit for review**。
3. 选择自动发布或暂缓发布。
4. 确认提交。
5. 留意开发者邮箱：
   - 审核通过/拒绝通知。
   - 政策警告、下架通知。
   - 用户举报。
6. 审核时长：
   - 多数几天内完成。
   - 新开发者、新扩展、敏感权限、较大代码变更可能 1–3 周。
   - 超过 3 周仍 pending，联系开发者支持。

### 被拒后

1. 阅读拒绝邮件中的政策条款和问题描述。
2. 在仪表盘修正包、Privacy 页或商店资料。
3. 提高版本号，重新上传，重新提交。
4. 如果认为误判，使用仪表盘的 **Appeal** 按钮；账号级问题从账号页面申诉。
5. 不要重复提交完全相同的包；每次重提都要针对拒绝原因修改。

---

## 9. 发布后

### 9.1 首次发布验收

- 在干净的 Chrome 用户配置中从商店安装。
- 确认商店分配的新扩展 ID。
- 测试：创建工作区、切换、关闭、恢复、搜索、固定页、右键菜单。
- 测试未安装本地 helper 时的降级提示。
- 用商店 ID 重新运行本地组件安装器，确认本地应用功能可用。
- 检查商店页面截图、文案、隐私政策链接是否正常。

### 9.2 本地组件与商店 ID

商店版扩展 ID 与开发版不同。发布后：

```powershell
powershell -ExecutionPolicy Bypass -File .\installers\windows\install.ps1 -ExtensionId <商店扩展ID>
```

同时更新 README、安装器和发布页，避免用户用旧 ID 注册失败。

### 9.3 更新流程

1. 修改代码。
2. 提高 `manifest.json` 的 `version`。
3. `npm ci && npm run check && npm run build`。
4. 重新打 ZIP，确认 manifest 在根目录。
5. 仪表盘上传新包。
6. 填写本次变更说明（如有）。
7. 提交审核。
8. 审核通过后自动发布，或手动发布。

### 9.4 持续合规

- 隐私政策链接必须长期可访问；链接失效可能被下架。
- 数据处理方式变化时，更新隐私政策并在应用内通知用户。
- 不要购买评分、刷量或诱导好评。
- 及时处理用户举报和审核邮件。
- 保留旧版本包和校验和，便于回滚排查。

---

## 10. 总检查清单

### 代码与合规

- [x] 名称已定稿：`BrowserSpace - Your browser workspace, always by your side`（提交前建议再查一次商标与商店）
- [x] manifest 描述 ≤132 字符，中英文语言包已加入
- [ ] 版本号已提升，且高于上一版
- [x] `history` 保留为必需权限，首次说明与隐私政策已披露
- [x] 每个权限都有真实用途，没有“以后可能用”的权限
- [x] 首次使用有隐私说明与同意
- [ ] 隐私政策公开可访问，含 Limited Use 声明（内置页已完成，待托管）
- [ ] 商店页面、Privacy 页、隐私政策、实际行为四者一致
- [x] 本地 helper 不在 ZIP 中，未安装时核心功能可用
- [x] 没有远程代码、`eval`、动态脚本
- [x] 代码没有混淆；压缩构建可接受
- [x] 128 图标四周有 16px 透明留白
- [ ] 截图 1–5 张，1280×800 或 640×400
- [ ] 440×280 促销图（建议）
- [ ] 中英文商店文案（SOP 已备好，待填入仪表盘）
- [x] 测试说明写清“核心功能不需要 helper”（见 7.2）

### 账号与提交

- [ ] Google 账号已开启两步验证
- [ ] 已支付 $5 注册费
- [ ] 联系邮箱已验证
- [ ] Trader / Non-Trader 已声明
- [ ] ZIP 解压后根目录直接是 manifest.json
- [ ] 包体 <2GB
- [ ] Package / Store listing / Privacy / Distribution 全部完成
- [ ] 已提交审核并收到确认
- [ ] 审核通过后完成商店安装验收
- [ ] 用商店 ID 重新注册本地组件
- [ ] README 与发布页已更新商店安装说明

---

## 11. 常见拒绝原因与对策

| 原因 | 表现 | 对策 |
| --- | --- | --- |
| 权限说明不充分 | “Use of Permissions” 拒绝 | 每个权限写清具体功能；删除未使用权限 |
| 单一用途 | 认为本地应用与标签管理无关 | 文案收口为“工作区资源”；必要时拆分扩展 |
| 隐私政策缺失/不一致 | 要求补充政策或指出数据声明不符 | 公开政策；Privacy 页、商店文案、实际行为逐项对齐 |
| 浏览活动未披露 | Limited Use 违规 | 商店页面 + 应用内显著说明 + 同意 |
| 远程代码 | 发现远程脚本或动态执行 | 全部打包；移除远程加载 |
| 代码混淆 | 无法审查 | 保留可读源码；只做常规 minify |
| 名称侵权/仿冒 | 商标投诉或名称混淆 | 改用独特品牌名 |
| 功能不完整 | 审核员无法测试核心功能 | 写清测试步骤；确保无需 helper 也能完成核心流程 |
| 截图误导 | 截图与实际 UI 不符 | 使用真实界面截图 |
| 隐私政策链接失效 | 下架警告 | 使用稳定托管，定期检查 |

---

## 12. 建议时间表

| 日期 | 任务 |
| --- | --- |
| D0 | 定名；注册开发者账号；开启 2SV；支付 $5；完成 Trader 声明 |
| D0–D1 | 权限审计；确认 `history` 保留；检查首次隐私说明 |
| D1 | 替换隐私政策占位符并公开托管；准备支持/主页 URL |
| D2 | 检查 128 图标；拍摄 4–5 张截图；制作 440×280 促销图 |
| D2 | 写中英文商店文案与测试说明 |
| D3 | `npm run check`、构建、打 ZIP、校验 manifest |
| D3 | 上传、填写 Privacy/Distribution、提交审核 |
| D4–D10 | 等待审核；准备演示视频和 FAQ |
| 通过后 | 商店安装验收；用商店 ID 注册本地组件；更新 README |

### 当前仓库改造状态（2026-11-04）

| 项目 | 状态 |
| --- | --- |
| manifest 中英文语言包 | 已完成：`default_locale: "en"`，`_locales/en`、`_locales/zh_CN` |
| 首次隐私说明与同意 | 已完成：一次性说明卡，点击“开始使用”后不再出现；不申请额外权限 |
| 设置页隐私入口 | 已完成：设置中可再次打开隐私政策 |
| 内置隐私政策页 | 已完成初稿：`apps/extension/public/privacy.html`，含中英文与 Limited Use 声明；发布前替换占位符 |
| 128 商店图标留白 | 已完成：非透明区域 `x=16..111`、`y=21..106`，四周至少 16px |
| `history` 权限 | 已决定保留为必需权限，不做运行时权限请求；`tests/locales.test.ts` 锁定该决定 |
| 隐私页深浅色可读性 | 已完成：修复样式顺序导致深色模式卡片文字不可读的问题，浅色/深色均已核对 |
| 安装包 | 已完成：`dist/BrowserSpace-0.1.0.zip`（约 139 KB），含 `_locales`、`privacy.html`、图标，不含设计源文件 |
| 名称 | 已定稿：`BrowserSpace - Your browser workspace, always by your side`，已同步到 manifest、侧栏标题、语言包、隐私页与 README |
| 首次说明卡实测 | 待办：需在真实 Chrome 侧栏中点击验证；侧栏后端会拒绝普通标签页发来的消息，未用普通标签页绕过 |
| 商店截图、促销图、账号注册、公开隐私政策 URL | 待办 |

---

## 附录 A：隐私政策模板

> 以下为模板，发布前替换 `[开发者名称]`、`[联系邮箱]`、`[生效日期]`、`[隐私政策 URL]`，并请法律专业人士确认。

```markdown
# BrowserSpace - Your browser workspace, always by your side 隐私政策

生效日期：[生效日期]
开发者：[开发者名称]
联系方式：[联系邮箱]

## 1. 适用范围

本政策适用于 Chrome 扩展 BrowserSpace - Your browser workspace, always by your side（以下简称“本扩展”）。

## 2. 我们处理哪些数据

本扩展在本机处理以下数据，用于提供工作区管理功能：

- 标签页的 URL、标题和图标；
- 用户创建的工作区名称、颜色、固定页面和应用关联；
- 用户在搜索框中输入的内容，以及为显示搜索结果而查询的当前 Chrome 配置中的浏览历史；
- 本地应用的名称、运行状态、日志摘要和预览地址；
- 扩展设置和界面语言。

本扩展不读取页面正文、表单内容、密码、支付信息或通讯内容。

## 3. 数据如何存储

- 工作区、固定页面、应用关联和设置保存在浏览器的 `chrome.storage.local`。
- 运行时标签映射保存在 `chrome.storage.session`，浏览器重启后清除。
- 上述数据保存在用户本机，不上传到开发者服务器。
- 可选的本地组件（Windows helper）在本机保存本地应用的路径、参数、环境变量和日志；这些信息不进入扩展存储，也不上传。

## 4. 数据如何共享

我们不出售用户数据，不向广告平台、数据经纪商或信息转售商传输用户数据，不将用户数据用于个性化广告、信用评估或借贷。

除以下情况外，我们不会共享用户数据：

- 用户明确要求或同意；
- 为遵守法律、法规或有效法律程序；
- 为调查滥用、欺诈或安全事件所必需。

## 5. 浏览历史

只有当用户在搜索框中输入内容时，本扩展才会查询当前 Chrome 配置中的浏览历史并显示匹配结果。查询和结果显示都在本机完成，历史记录不会被上传、保存到开发者服务器或用于广告。

## 6. 本地应用

本地应用功能需要用户自行安装 Windows 本地组件。组件只与用户本机通信，用于启动、停止、查看状态和读取日志摘要。应用路径、命令、参数和环境变量仅保存在本机组件配置中。

## 7. 数据保留与删除

- 用户可以在扩展内删除工作区、固定页面和应用关联。
- 卸载扩展会清除浏览器为该扩展保存的本地数据。
- 本地组件保存的数据可通过卸载脚本或手动删除其数据目录清除。
- 我们不在服务器上保留用户数据，因此不存在服务器端删除流程。

## 8. 安全

我们采用浏览器提供的扩展存储和权限边界，并限制本地组件只访问用户授权的项目。任何系统都无法保证绝对安全；请勿在扩展或日志中写入密码、Token 等敏感信息。

## 9. 儿童

本扩展不面向 13 岁以下儿童，也不主动收集儿童个人信息。

## 10. 政策更新

我们可能更新本政策。重大变更会在扩展界面或本页面通知用户。继续使用即表示接受更新后的政策。

## 11. 联系方式

如有隐私问题，请联系：[联系邮箱]

## 12. Limited Use

本扩展对用户数据的使用遵守 Chrome Web Store User Data Policy，包括 Limited Use 要求。我们仅将数据用于提供和改进本扩展已披露的单一用途，不出售用户数据，不将数据用于个性化广告、信贷评估或与单一用途无关的目的。
```

托管建议：

- 仓库内置页面：`apps/extension/public/privacy.html`，发布前替换 `[开发者名称]`、`[联系邮箱]`、`[生效日期]`。
- GitHub Pages：把内置页面复制到 `docs/privacy.html` 或独立仓库，开启 Pages。
- 确认 URL 无需登录、HTTPS、全球可访问。
- 在商店 Privacy 页、GitHub 首页、README 中都放同一个 URL。

---

## 附录 B：官方参考链接

- 注册开发者账号：<https://developer.chrome.com/docs/webstore/register>
- 准备发布：<https://developer.chrome.com/docs/webstore/prepare>
- 发布流程：<https://developer.chrome.com/docs/webstore/publish>
- 审核流程：<https://developer.chrome.com/docs/webstore/review-process>
- 计划政策：<https://developer.chrome.com/docs/webstore/program-policies>
- 单一用途与质量：<https://developer.chrome.com/docs/webstore/program-policies/quality-guidelines>
- 权限使用：<https://developer.chrome.com/docs/webstore/program-policies/permissions>
- 隐私政策：<https://developer.chrome.com/docs/webstore/program-policies/privacy>
- Limited Use：<https://developer.chrome.com/docs/webstore/program-policies/limited-use>
- 用户数据 FAQ：<https://developer.chrome.com/docs/webstore/program-policies/user-data-faq>
- 代码可读性：<https://developer.chrome.com/docs/webstore/program-policies/code-readability>
- 商店图片规格：<https://developer.chrome.com/docs/webstore/images>
- 分发设置：<https://developer.chrome.com/docs/webstore/cws-dashboard-distribution>
- Privacy 页字段：<https://developer.chrome.com/docs/webstore/cws-dashboard-privacy>
- Trader 声明：<https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure>
- Trader FAQ：<https://developer.chrome.com/docs/webstore/program-policies/trader-verification-faq>
