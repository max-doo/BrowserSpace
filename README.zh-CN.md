<div align="center">

[English](README.md) | 简体中文

# BrowserSpace - Your browser workspace, always by your side

**将散乱的标签页转化为井井有条的生产力工作区。**  
深度融合 Chrome 原生标签组 · 智能休眠与一键还原 · 常用入口常驻 · 本地开发服务联动

[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-blue?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/gpoahokcbbpjnbmggoblbnpoflalambn)
[![Chrome 116+](https://img.shields.io/badge/Chrome-116%2B-success?logo=googlechrome&logoColor=white)](https://www.google.com/chrome/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)](#-快速上手)

<br/>

<img src="docs/images/00-hero-workspace.jpg" alt="BrowserSpace - 你的浏览器工作空间" width="800" />

<p><em>专为知识工作者、重度浏览器用户与全栈开发者设计的 Chrome 侧栏工作区管理扩展。</em></p>

</div>

---

## 💡 为什么选择 BrowserSpace？

现代网页办公和开发中，浏览器标签经常迅速膨胀到上百个：窗口杂乱、系统内存被严重消耗、找一个页面要翻找半天，而在不同项目之间切换上下文更是痛苦。

Chrome 自带的标签页组虽然有所帮助，但关闭标签组意味着丢失上下文，且无法常驻关键项目入口。**BrowserSpace 通过 Chrome 原生侧栏（Side Panel），为每个项目建立独立的工作区上下文：**

* ⚡ **原生双向深度同步**：侧栏工作区与 Chrome 原生标签组实时互通，改名、调色、换顺序全自动双向同步，无需改变既有习惯。
* 🍃 **智能休眠与一键唤醒**：暂时不用的项目整组关闭释放宝贵内存；侧栏完整保存页面快照与排序，再次点击秒级恢复。
* 📌 **常用入口一键固定**：看板、需求文档、设计稿常驻工作区顶部，即便标签关闭，入口永不丢失。
* 🔍 **全局聚合即时搜索**：单个搜索框同时检索所有打开的标签、固定页面、休眠快照以及浏览器历史记录。
* 🛠️ **开发服务一体化管理（可选）**：可在工作区中直接绑定并监控本地开发服务（如 Vite、FastAPI、Next.js），启动项目直接连带打开网页。
* 🔒 **100% 纯本地优先与隐私保障**：所有工作区配置与快照数据仅存储在本地设备（`chrome.storage`），零云端传输，零隐私外泄风险。

---

## 📸 功能特性一览

### 1. 标签视图与多工作区切换 (Tab View)

用标签式工作区快速切换不同场景，顶部直观呈现工作区标签并配有专属主题色圆点。一屏切换工作区、保持当前浏览上下文，适合高频切换；工作区内分为**常用固定应用**与**当前页面列表**，操作逻辑一目了然。

<div align="center">
  <img src="docs/images/01-tab-view.jpg" alt="标签视图" width="800" />
</div>

* **一屏切换工作区**：直观的顶部标签栏与主题色标记，不同项目场景无缝穿梭。
* **灵活添加**：支持将当前标签直接收纳、从现有打开标签中批量选择，或手动添加网址。
* **自由排序**：直接拖拽页面条目进行排序，或跨工作区拖动归类。

---

### 2. 列表视图与分组整理 (List View)

按分组纵向展开，适合集中整理与多项目批量浏览。纵向查看所有工作区，展开与折叠更清晰。

<div align="center">
  <img src="docs/images/02-list-view.jpg" alt="列表视图" width="800" />
</div>

* **纵向查看所有工作区**：多个项目并行时，展开或折叠特定项目组，无需频繁切换标签页。
* **随时切换**：点击底部视图按钮，即可在“标签视图”与“列表视图”之间无缝切换。

---

### 3. 快速搜索与直达 (Instant Search)

跨页面与历史记录搜索，常用内容随手可达，无需离开当前网页。在侧栏底部输入关键词，即时呈现匹配项：

<div align="center">
  <img src="docs/images/03-instant-search.jpg" alt="快速搜索与直达" width="800" />
</div>

* **多维度覆盖**：同步模糊检索所有工作区已打开标签、固定入口、休眠快照及当前 Chrome 配置的浏览历史。
* **一键直达**：点击结果直接跳转聚焦到对应标签或工作区。
* **常用应用快速入口**：集成应用管理与快捷直达入口，生产力工具即点即用。

---

### 4. 标签组休眠与零内存负担 (Hibernation & 1-Click Restore)

当你完成某阶段任务时，直接从侧栏或浏览器关闭标签组：

<div align="center">
  <img src="docs/images/04-workspace-restore.png" alt="工作区休眠与恢复" width="480" />
</div>

* **释放系统资源**：浏览器标签被安全关闭，释放被占用的 CPU 与内存。
* **上下文完整保留**：工作区标记为“未打开”，但组内所有页面标题、网址和顺序完整归档为“待恢复”。
* **按需点击唤醒**：点击任意保存页面，BrowserSpace 自动复用或一键重建原生标签组并恢复该页面。

---

### 5. 本地开发应用一体化联动 (Local Dev Apps)

> 💡 *该功能专为全栈与前端开发者设计（仅需使用标签管理的用户完全无需配置）。*

将本地 Web 开发项目作为工作区资源一体化管理：

<div align="center">
  <img src="docs/images/05-workspace-local-apps.png" alt="本地开发应用管理" width="480" />
</div>

* **状态感知**：实时感知 Vite、Next.js、FastAPI、Django 等本地服务的运行状态（运行中、已停止、启动中）。
* **一键启停**：在侧栏直接启动或停止服务，自动关联并打开本地预览页面（如 `http://localhost:5173`）。
* **日志直读**：侧栏内置简易日志查看器，无需切回终端即可确认构建与错误信息。

---

### 6. 个性化偏好与数据安全 (Settings & Privacy)

<div align="center">
  <img src="docs/images/06-workspace-settings.png" alt="设置与数据管理" width="480" />
</div>

* **自动归类**：可选开启新建标签自动识别并归入当前激活工作区。
* **多语言支持**：原生支持简体中文与英文自适应。
* **快捷键配置**：一键直达 Chrome 扩展快捷键设置。
* **数据导入与导出**：一键将工作区与固定入口导出为 JSON 文件，随时备份迁移。

---

## 🚀 快速上手

### 步骤 1：安装扩展

* **方式 A：Chrome 应用商店（推荐）**
  直接从 [Chrome Web Store](https://chromewebstore.google.com/detail/gpoahokcbbpjnbmggoblbnpoflalambn) 安装，自动更新，无需开启开发者模式。

* **方式 B：Chrome 应用商店 + 本地服务安装包（需要本地开发服务联动时）**
  1. 按方式 A 从 Chrome 应用商店安装扩展；
  2. 从 [GitHub Releases](../../releases) 下载并运行 `BrowserSpace-LocalHost-<版本>-windows-x64-setup.exe`。它只安装本地服务并注册商店版扩展 ID，不会改动扩展；
  3. 重新打开 BrowserSpace 侧栏即可。

  直接下载：[BrowserSpace-LocalHost-windows-x64-setup.exe](https://github.com/max-doo/BrowserSpace/releases/latest/download/BrowserSpace-LocalHost-windows-x64-setup.exe)

* **方式 C：Windows 完整安装包（仅在无法访问 Chrome 应用商店时使用）**
  1. 从 [GitHub Releases](../../releases) 下载 `BrowserSpace-<版本>-windows-x64-setup.exe` 并运行。它会安装本地开发服务联动组件，并将扩展解压到 `%LOCALAPPDATA%\BrowserSpace\ChromeExtension`；
  2. 在 Chrome 地址栏打开 `chrome://extensions`，开启右上角“开发者模式”；
  3. 点击“加载已解压的扩展程序”，选择上面的解压目录即可。

  后续更新时运行新版安装包，再到扩展管理页点“重新加载”。

* **方式 D：手动加载 zip 包（macOS / Linux 用户，或不想用安装包的 Windows 用户）**
  1. 下载 `BrowserSpace-<版本>.zip` 并解压到任意目录；
  2. 在 Chrome 打开 `chrome://extensions`，开启“开发者模式”；
  3. 点击“加载已解压的扩展程序”，选择解压后的目录。

* **方式 E：从源码构建（开发者）**
  1. 下载或克隆本仓库；
  2. 运行 `pnpm install && pnpm run build`；
  3. 在 Chrome 地址栏打开 `chrome://extensions` 并开启右上角“开发者模式”；
  4. 点击“加载已解压的扩展程序”，选择项目下的 `dist/extension` 目录。

### 步骤 2：打开侧栏
点击 Chrome 浏览器右上角工具栏的 **BrowserSpace** 图标，即可在右侧展开原生侧栏面板（建议点击图钉图标将其固定在工具栏）。

### 步骤 3：开启你的工作区
1. 点击侧栏顶部的 **“＋”** 新建你的第一个项目工作区（如“核心开发”、“资料调研”）；
2. 点击 **“添加页面”**，把当前网页或已打开标签加入工作区；
3. 将高频使用的项目看板或关键文档点击 **“固定”**。

---

## ⚙️ 本地组件安装说明（可选功能）

商店版如需在工作区中启动和停止本机开发命令，从 [GitHub Releases](../../releases) 下载并运行 `BrowserSpace-LocalHost-<版本>-windows-x64-setup.exe`，它会自动为商店扩展 ID 注册本地服务。

Windows 完整安装包会为它解压出的扩展注册本地组件。macOS / Linux 暂无本地组件（不影响标签与工作区管理功能）。zip 或源码加载的扩展如需本地服务，可手动注册：

1. 复制扩展 ID：商店版为 `gpoahokcbbpjnbmggoblbnpoflalambn`；手动加载的版本在 `chrome://extensions` 页面查看；
2. 打开 Windows PowerShell，执行当前用户的单机安装脚本：
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\installers\windows\install.ps1 -ExtensionId 你的扩展ID
   ```
3. 重新打开扩展侧栏，点击右上角“应用管理”添加本地项目即可。

> *注：本地组件仅支持 Windows，采用严格的回环地址（127.0.0.1）通信与受控 Windows Job 隔离，不上传任何代码或系统数据。*

在 Windows x64 环境中安装项目依赖、Go 和 NSIS 后，以下脚本可生成与 Releases 相同的发布产物：

```powershell
# 生成 Windows 一键安装包 dist\BrowserSpace-<版本>-windows-x64-setup.exe
powershell -ExecutionPolicy Bypass -File .\installers\windows\build-setup.ps1

# 生成独立本地服务安装包 dist\BrowserSpace-LocalHost-<版本>-windows-x64-setup.exe
powershell -ExecutionPolicy Bypass -File .\installers\windows\build-host-setup.ps1

# 生成手动加载用 zip 包 dist\BrowserSpace-<版本>.zip
powershell -ExecutionPolicy Bypass -File .\scripts\build-extension-zip.ps1
```

若 `makensis.exe` 不在 PATH 中，给 `build-setup.ps1` 传入 `-MakeNsis` 指定它的路径。

---

## 🔒 隐私与合规承诺

BrowserSpace 极其重视用户隐私与数据主权：

* **无远端传输**：BrowserSpace 没有云端后台服务器，绝不向任何外部第三方传输你的浏览活动、历史记录或工作区数据。
* **本地沙盒存储**：所有工作区配置、页面标题与图标缓存均保存在 Chrome 提供的安全本地存储（`chrome.storage.local` 与 `chrome.storage.session`）。
* **权限最小化**：请求的 `tabs`、`tabGroups`、`history` 等权限仅用于在侧栏展现、同步和检索工作区资源。
* 完整的隐私政策请参阅 [Privacy Policy](apps/extension/public/privacy.html)。

---

## 💻 参与开发与架构

欢迎社区开发者贡献代码或提出建议！

<details>
<summary><b>🛠️ 本地开发环境搭建与测试指南（点击展开）</b></summary>

### 环境要求
- Node.js >= 22.12 或 24+
- pnpm >= 9 或 10+
- Go >= 1.25（仅在编译本地 Native Host 时需要）

### 常用命令
```powershell
# 安装依赖
pnpm install

# 启动扩展热更新开发服务 (Vite)
pnpm run dev:extension

# 运行自动化测试与类型检查
pnpm run check

# 构建生产版本 (输出至 dist/extension)
pnpm run build
```

### 文档索引
- 核心技术实现与 Chromium API 边界：[技术规格备忘录](docs/technical-spec.md)
- 自动化验证与测试基线：[开发验收记录](docs/development-validation.md)
- Chrome 应用商店上架 SOP：[发布规范与流程](docs/chrome-web-store-publishing-sop.md)
- 界面视觉设计准则：[设计规范](DESIGN.md)

</details>

---

## 📄 开源许可证

本项目采用 [MIT License](LICENSE) 开源。
