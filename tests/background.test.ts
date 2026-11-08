import { afterEach, describe, expect, it, vi } from 'vitest';

describe('后台消息来源与分组事件', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); });

  async function loadBackground() {
    const onMessage = { addListener: vi.fn() };
    const onGroupRemoved = { addListener: vi.fn() };
    const onGroupCreated = { addListener: vi.fn() };
    const onGroupMoved = { addListener: vi.fn() };
    const onGroupUpdated = { addListener: vi.fn() };
    const onTabRemoved = { addListener: vi.fn() };
    const sendMessage = vi.fn(async () => undefined);
    const setPanelBehavior = vi.fn(async () => undefined);
    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test-extension',
        getURL: (path: string) => `chrome-extension://test-extension/${path}`,
        onMessage,
        sendMessage,
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
      },
      bookmarks: { onCreated: { addListener: vi.fn() }, onChanged: { addListener: vi.fn() }, onMoved: { addListener: vi.fn() }, onRemoved: { addListener: vi.fn() }, onImportBegan: { addListener: vi.fn() }, onImportEnded: { addListener: vi.fn() } },
      sidePanel: { setPanelBehavior },
      tabGroups: { onRemoved: onGroupRemoved, onCreated: onGroupCreated, onMoved: onGroupMoved, onUpdated: onGroupUpdated },
      tabs: { onRemoved: onTabRemoved },
    });
    await import('../apps/extension/src/background/index');
    const listener = onMessage.addListener.mock.calls[0][0] as (
      message: unknown, sender: Partial<chrome.runtime.MessageSender>, respond: (response: unknown) => void
    ) => boolean;
    const removeGroup = onGroupRemoved.addListener.mock.calls[0][0] as (group: chrome.tabGroups.TabGroup) => void;
    const removeTab = onTabRemoved.addListener.mock.calls[0][0] as (tabId: number, info: chrome.tabs.OnRemovedInfo) => void;
    const createGroup = onGroupCreated.addListener.mock.calls[0]?.[0] as ((group: chrome.tabGroups.TabGroup) => void) | undefined;
    const moveGroup = onGroupMoved.addListener.mock.calls[0]?.[0] as ((group: chrome.tabGroups.TabGroup) => void) | undefined;
    return { listener, setPanelBehavior, removeGroup, removeTab, sendMessage, createGroup, moveGroup };
  }

  it('在事件处理前配置工具栏打开侧栏', async () => {
    const { setPanelBehavior } = await loadBackground();
    expect(setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: true });
  });

  it('拒绝普通网页、其他扩展、Content Script 和其他扩展页面', async () => {
    const { listener } = await loadBackground();
    const respond = vi.fn();
    for (const sender of [
      { id: 'test-extension', url: 'https://example.org/' },
      { id: 'other-extension', url: 'chrome-extension://test-extension/sidepanel.html' },
      { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html', tab: { id: 1 } },
      { id: 'test-extension', url: 'chrome-extension://test-extension/other.html' },
    ]) {
      expect(listener({ type: 'GROUP_PROBE', windowId: 1 }, sender as Partial<chrome.runtime.MessageSender>, respond)).toBe(false);
      expect(respond).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: 'PERMISSION_DENIED' }) }));
    }
  });

  it('可信侧栏也不能提交任意命令或 Native 动作', async () => {
    const { listener } = await loadBackground();
    const respond = vi.fn();
    expect(listener({ type: 'APP_START', command: 'cmd.exe' }, {
      id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html',
    }, respond)).toBe(false);
    expect(respond).toHaveBeenCalledWith(expect.objectContaining({ error: expect.objectContaining({ code: 'INVALID_REQUEST' }) }));
  });

  it('浏览器删除事件先处理工作区删除，再通知侧栏刷新', async () => {
    // resetModules 后取得与后台相同的类实例。
    const { WorkspaceService: Service } = await import('../apps/extension/src/background/workspace-service');
    const removed = vi.spyOn(Service.prototype, 'removeGroup').mockResolvedValue(true);
    const { removeGroup, sendMessage } = await loadBackground();
    const group = { id: 10, windowId: 1, title: '研究', color: 'green', collapsed: false } as chrome.tabGroups.TabGroup;
    removeGroup(group);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledWith({ type: 'CHANGED' }));
    expect(removed).toHaveBeenCalledWith(group, expect.any(Number));
    expect(removed.mock.invocationCallOrder[0]).toBeLessThan(sendMessage.mock.invocationCallOrder[0]);
  });

  it('关闭整个窗口期间的分组移除不删除工作区', async () => {
    const { WorkspaceService: Service } = await import('../apps/extension/src/background/workspace-service');
    const removed = vi.spyOn(Service.prototype, 'removeGroup').mockResolvedValue(true);
    const { removeGroup, removeTab, sendMessage } = await loadBackground();
    removeTab(1, { windowId: 1, isWindowClosing: true });
    removeGroup({ id: 10, windowId: 1 } as chrome.tabGroups.TabGroup);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(2));
    expect(removed).not.toHaveBeenCalled();
  });

  it('实际恢复失败时返回操作错误，不要求用户确认重建', async () => {
    const { WorkspaceService: Service } = await import('../apps/extension/src/background/workspace-service');
    const execute = vi.spyOn(Service.prototype, 'execute');
    const { listener } = await loadBackground();
    const sender = { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html' };
    for (const message of ['标签创建失败', '未能确认分组已完整恢复']) {
      execute.mockRejectedValueOnce(new Error(message));
      const respond = vi.fn();
      listener({ action: { type: 'WORKSPACE_RESUME', id: 'work' }, windowId: 1 }, sender, respond);
      await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(expect.objectContaining({
        ok: false, error: { code: 'ACTION_FAILED', message },
      })));
    }
  });

  it("浏览器新建分组事件不重排工作区顺序（order=false），拖动分组才同步（order=true）", async () => {
    const { WorkspaceService: Service } = await import("../apps/extension/src/background/workspace-service");
    const syncGroups = vi.spyOn(Service.prototype, "syncGroups").mockResolvedValue(false);
    vi.spyOn(Service.prototype, "reconcileGroups").mockResolvedValue(false);
    const { createGroup, moveGroup } = await loadBackground();
    createGroup!({ id: 10, windowId: 1, title: "新组", color: "blue" } as chrome.tabGroups.TabGroup);
    await vi.waitFor(() => expect(syncGroups).toHaveBeenCalledWith(1, 10, false, 10));

    syncGroups.mockClear();
    moveGroup!({ id: 10, windowId: 1, title: "新组", color: "blue" } as chrome.tabGroups.TabGroup);
    await vi.waitFor(() => expect(syncGroups).toHaveBeenCalledWith(1, undefined, true, 10));
  });

  describe('本地应用启动不隐式新增工作区关联', () => {
    const sender = { id: 'test-extension', url: 'chrome-extension://test-extension/sidepanel.html' };
    async function setup(apps: { appId: string; workspaceId: string }[]) {
      const { WorkspaceService: Service } = await import('../apps/extension/src/background/workspace-service');
      vi.spyOn(Service.prototype, 'config').mockResolvedValue({ apps } as never);
      const execute = vi.spyOn(Service.prototype, 'execute');
      const openApp = vi.spyOn(Service.prototype, 'openApp').mockResolvedValue(undefined);
      const loaded = await loadBackground();
      const runtime = (globalThis as unknown as { chrome: { runtime: Record<string, unknown> } }).chrome.runtime;
      runtime.sendNativeMessage = vi.fn(async (_host: string, message: { requestId: string }) => ({
        protocolVersion: 1, requestId: message.requestId, ok: true,
        data: { appId: 'app-1', status: 'ready', previewUrl: 'http://127.0.0.1:5173/' },
      }));
      return { ...loaded, execute, openApp };
    }
    const start = (listener: (m: unknown, s: unknown, r: (x: unknown) => void) => boolean, action: object) => {
      const respond = vi.fn();
      listener({ action: { type: 'NATIVE', method: 'APP_START', appId: 'app-1', ...action }, windowId: 1 }, sender, respond);
      return respond;
    };

    it('不带工作区启动：打开独立页面，且不写入任何关联', async () => {
      const { listener, execute, openApp } = await setup([{ appId: 'app-1', workspaceId: 'a' }]);
      const respond = start(listener as never, {});
      await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(expect.objectContaining({ ok: true })));
      expect(openApp).toHaveBeenCalledWith(1, 'app-1', 'http://127.0.0.1:5173/', undefined);
      expect(execute).not.toHaveBeenCalled();
    });

    it('指定了未关联的工作区时拒绝启动，也不自动关联', async () => {
      const { listener, execute, openApp } = await setup([{ appId: 'app-1', workspaceId: 'a' }]);
      const respond = start(listener as never, { workspaceId: 'b', openInWorkspace: true });
      await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(expect.objectContaining({ ok: false })));
      expect(openApp).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
    });

    it('指定已关联的工作区时放进该工作区', async () => {
      const { listener, openApp } = await setup([{ appId: 'app-1', workspaceId: 'a' }]);
      const respond = start(listener as never, { workspaceId: 'a', openInWorkspace: true });
      await vi.waitFor(() => expect(respond).toHaveBeenCalledWith(expect.objectContaining({ ok: true })));
      expect(openApp).toHaveBeenCalledWith(1, 'app-1', 'http://127.0.0.1:5173/', 'a');
    });
  });
});