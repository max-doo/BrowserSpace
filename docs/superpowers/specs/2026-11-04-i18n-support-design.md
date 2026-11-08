# BrowserSpace 国际化与语言切换设计文档

## 1. 背景与意图 (Intent & Why)
BrowserSpace 目前的用户界面与扩展通知全部为简体中文。为了使非中文用户能够顺畅使用 BrowserSpace，并给多语言用户提供灵活偏好设置，需要增加英文版本支持，并支持在设置中动态切换语言，且初始默认跟随宿主浏览器的语言环境。

## 2. 目标、非目标与反向目标 (Goals, Non-Goals, Anti-Goals)
### 目标 (Goals)
1. **完整英文版支持**：覆盖 Sidepanel 侧栏所有界面（标签管理、搜索、工作区管理、本地应用管理、设置弹窗、错误提示与确认框）。
2. **语言切换能力**：在“设置”弹窗中提供语言配置选项，支持三种模式：
   - 跟随浏览器 (Auto / Follow Browser，默认)
   - 简体中文 (Simplified Chinese)
   - English
3. **后台与系统级协同**：
   - 右键菜单“移入工作区”按激活语言动态显示为中文或英文。
   - 新建工作区的默认占位名称按激活语言自动匹配（中文：“工作区”，英文：“Workspace”）。
4. **强类型与零运行时外部依赖**：通过 TypeScript 类型安全词表防止漏翻，无额外三方包引入，保持产物体积轻量。

### 非目标 (Non-Goals)
- 暂不扩展日文、韩文、法语等除中英以外的语言（未来可通过向词表增添模块平滑扩充）。
- 本地 Native Host 的标准控制台输出和 Go 内部错误日志不需要做复杂本地化，保持英文/核心错误码。

### 反向目标 (Anti-Goals)
- 不能为了多语言引入体积庞大的重量级三方库（如引入全量 i18next 导致打包体积剧增）。
- 不能依赖仅支持浏览器级别的 `chrome.i18n.getMessage`，避免失去在扩展内部独立切换语言的能力。
- 不能破坏已有用户的 `config.settings` 存储结构与持久化兼容性。

## 3. 约束条件 (Constraints)
1. **向后兼容性**：已有用户的配置中无 `language` 字段，需默认平滑解析为 `auto`，既有单元测试与导入导出 JSON 不能被破坏。
2. **扩展环境限制**：侧栏运行于 Chrome Sidepanel 环境，后台运行于 MV3 Service Worker。两端语言解析策略必须完全一致。
3. **测试覆盖**：现有的 47 项单元测试及 `npm run check`（ESLint + TSC + Vitest + Vite Build）必须保持 100% 通过，并为 i18n 补充单元测试。

## 4. 方案评估 (Approaches)
1. **方案 1：轻量自研类型安全 i18n 模块（已选定）**
   - 采用纯 TypeScript 实现中英字典，以 React Context / Hook 提供翻译与状态；无额外 npm 依赖，打包体积几乎零负担，类型系统静态校验漏译。
2. **方案 2：引入 `i18next` + `react-i18next`（未采纳）**
   - 引入额外依赖与约 40KB+ 额外体积，初始化存在异步加载时序，对于简单扩展偏重。
3. **方案 3：仅使用 Chrome 原生 `chrome.i18n` 与 `_locales`（未采纳）**
   - Chrome 原生机制无法在扩展内自由切换语言，必须修改操作系统或浏览器全局语言，无法满足“在设置中切换语言”的需求。

## 5. 详细设计 (The "How")

### 5.1 数据契约 (`packages/contracts/workspace.ts`)
- 定义语言类型：
  ```ts
  export type Language = "auto" | "zh" | "en";
  ```
- 拓展 `Settings` 结构：
  ```ts
  export type Settings = {
    autoGroup: boolean;
    language?: Language;
  };
  ```
- 校验函数 `validateConfig`：保持向下兼容，若 `language` 为 `"zh"` 或 `"en"` 或 `"auto"` 则保留，否则默认为 `"auto"`（或保持 optional）。
- 消息动作校验 `isAction` 对 `"SETTINGS"` 放行合法的 `language` 字段。

### 5.2 核心 i18n 模块 (`apps/extension/src/i18n/`)
- **词表结构**：
  - `zh.ts`：所有界面文字键值对（基准）。
  - `en.ts`：对照翻译，类型严格实现 `Record<keyof typeof zh, string>`，保证中英条目完全对齐。
- **解析机制**：
  - `resolveLanguage(settingLang?: Language): "zh" | "en"`：
    - 若指定 `"zh"` 则为中文；若指定 `"en"` 则为英文；
    - 若为 `"auto"` 或未设置，读取宿主环境：优先 `chrome.i18n.getUILanguage?.()` 或 `navigator.language`，若以 `zh` 开头则解析为 `"zh"`，否则默认为 `"en"`。
- **React Context 与 Hook**：
  - `I18nProvider` 订阅配置中的 `view.config.settings.language`，计算当前有效语言；
  - `useI18n()` 暴露 `t(key, params?)` 函数与当前 `resolvedLanguage` / `currentSetting`。

### 5.3 界面与设置改造 (`apps/extension/src/sidepanel/App.tsx`)
1. **文案替换**：将硬编码文本全面替换为 `t("...")` 调用。
2. **设置弹窗 (Settings Modal)**：
   - 新增“界面语言 / Language”选项块；
   - 提供下拉选框或单选：
     - 跟随浏览器 (Auto / Follow Browser)
     - 简体中文 (Simplified Chinese)
     - English
   - 更改后立即通过现有机制发送 `{ type: "SETTINGS", settings: { ...settings, language: newLang } }` 持久化，界面即时无感响应。

### 5.4 后台协同 (`apps/extension/src/background/`)
1. **右键菜单刷新 (`refreshMenus`)**：读取 `config.settings.language` 解析后的语言，动态创建中/英文根菜单：`"移入工作区"` 或 `"Move to workspace"`。
2. **默认工作区名称**：创建工作区时如果未指定名称，根据当前解析语言使用 `"工作区"` 或 `"Workspace"`。

## 6. 后续安排 (What's Next)
1. 获得用户审批设计方案。
2. 启动 `superpowers:writing-plans` 编制详细且可执行的实施任务清单。
3. 按 TDD 步骤依次实现词表、契约、侧栏替换、后台协同与单元测试验证。
