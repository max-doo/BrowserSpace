# 开发计划审阅记录

审阅日期：2026-11-03。初始目录只有 PRD、架构、协议、任务书和参考截图，尚无源代码、构建工具或 Git 仓库。

本记录保留开工前的审阅与当时 M0 交付边界。当前实现与测试请参见 [开发验收记录](development-validation.md)。

整体技术路线适合当前目标：扩展侧栏管理工作区、Tab Groups 实现折叠聚焦、Windows Native Host 按需启动本地服务。无需 Chromium Fork、云服务、数据库或额外状态框架。以下问题已修正文档；其中本地进程相关要求是 Milestone 2 的开工约束，不阻塞 Milestone 0。

| 问题 | 影响 | 当前有效方案 |
|---|---|---|
| PRD 和任务书使用不同阶段编号 | 易将静态验证、工作区管理、本地启动误认为同一次交付 | 统一使用任务书 Milestone 0–3，当前仅做 Milestone 0 |
| 单进程启动锁与每请求新建 Host 的通信方式不匹配 | 多窗口/并发请求可能重复启动服务 | 按用户和 appId 使用跨进程互斥，锁内核验持久状态 |
| 进程持久化与独立存活策略尚未具体落实，可靠性后置 | Host/Chrome 退出后服务可能被回收，后续无法可靠识别 | Milestone 2 先做 Windows 生命周期实验，之后选最小必要进程策略 |
| 健康 URL 没有定义身份依据 | HTTP 200 可能来自无关项目 | 区分可访问与身份已确认；未知监听实例拒绝复用，不得停止 |
| 本地受信配置缺少发现/关联入口 | 扩展没有办法获知 appId，启动闭环不完整 | Milestone 2 加只读 APP_LIST，用户选择并关联 Workspace |
| Side Panel 左侧固定被写成待验证扩展能力 | 可能以不存在的 API 或强制左侧作为实现目标 | 位置由用户在 Chrome 设置中控制，getLayout 只读且需版本降级 |
| 多包和完整测试目录在零代码阶段全部创建 | 增加尚无用途的工程成本 | 单 npm 包、实际需要的 contracts 和测试文件；Host 先保留说明 |

工作区恢复也有明确取舍：`storage.local` 保存业务实体，`storage.session` 保存同浏览器会话的运行时映射；跨浏览器重启不靠相同标题或 URL 猜测唯一归属。无法可靠恢复关联时提示用户重新关联或显式恢复保存入口，不自动批量打开页面。这是 Milestone 1 的实现要求。

停止功能只有在进程身份和子进程树验证通过后才能开放。其余情况下返回“不支持”。基础键盘操作、错误反馈在每个阶段提供，导入导出、快捷键、独占窗口模式仍按 P1 排序。

## 本轮交付边界

实现 Manifest V3、React 侧栏、静态工作区切换、窗口标签快照、消息校验、Chrome 适配层、网页 Mock 预览和用户主动触发的标签组验证。Native Client 只返回未接入；不申请 nativeMessaging 权限，不创建 Host、不写注册表、不启动用户项目。工作区 CRUD、真实标签归属和保存恢复留在 Milestone 1。

本轮没有获得 computer use 授权，因此不操作真实 Chrome。自动检查与真实浏览器验收分别记录，不能将单元测试通过写成真实 Chrome 通过。

## 核验来源

- [Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)：打开方式、面板参数、getLayout 的 Chrome 140+ 版本要求；没有设置面板 side 的方法。
- [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)：sendNativeMessage 每条请求产生新 Host、消息帧及 1 MiB Host 响应上限、Content Script 与来源验证边界。
- [Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage)：local 与 session 的生命周期；session 不能当作跨浏览器重启的标签身份。
- [Tab Groups API](https://developer.chrome.com/docs/extensions/reference/api/tabGroups)：组 ID 只在当前浏览器会话唯一、组折叠属性及按窗口查询。
- [Vite 8.3.5 配置](https://github.com/vitejs/vite/blob/v8.3.5/docs/config/build-options.md)：多入口构建、public 资源复制及 Rolldown 配置。
