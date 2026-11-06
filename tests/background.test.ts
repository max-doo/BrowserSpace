import { afterEach, describe, expect, it, vi } from 'vitest';

describe('后台消息来源与分组事件', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); });

  async function loadBackground() {
    const onMessage = { addListener: vi.fn() };
    const onGroupRemoved = { addListener: vi.fn() };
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
      tabGroups: { onRemoved: onGroupRemoved },
      tabs: { onRemoved: onTabRemoved },
    });
    await import('../apps/extension/src/background/index');
    const listener = onMessage.addListener.mock.calls[0][0] as (
      message: unknown, sender: Partial<chrome.runtime.MessageSender>, respond: (response: unknown) => void
    ) => boolean;
    const removeGroup = onGroupRemoved.addListener.mock.calls[0][0] as (group: chrome.tabGroups.TabGroup) => void;
    const removeTab = onTabRemoved.addListener.mock.calls[0][0] as (tabId: number, info: chrome.tabs.OnRemovedInfo) => void;
    return { listener, setPanelBehavior, removeGroup, removeTab, sendMessage };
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
});
