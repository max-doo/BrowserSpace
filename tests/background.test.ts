import { afterEach, describe, expect, it, vi } from 'vitest';

describe('后台消息来源', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  async function loadBackground() {
    const onMessage = { addListener: vi.fn() };
    const setPanelBehavior = vi.fn(async () => undefined);
    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test-extension',
        getURL: (path: string) => `chrome-extension://test-extension/${path}`,
        onMessage,
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
      },
      sidePanel: { setPanelBehavior },
    });
    await import('../apps/extension/src/background/index');
    const listener = onMessage.addListener.mock.calls[0][0] as (
      message: unknown, sender: Partial<chrome.runtime.MessageSender>, respond: (response: unknown) => void
    ) => boolean;
    return { listener, setPanelBehavior };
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
});
