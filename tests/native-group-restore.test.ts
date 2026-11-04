import { afterEach, describe, expect, it, vi } from "vitest";
import { restoreNativeGroup, type ClosedNativeGroup } from "../apps/extension/src/background/native-group-restore";

afterEach(() => vi.useRealTimers());

function fixture() {
  vi.useFakeTimers();
  const workspace = { id: "work", name: "工作", color: "blue" as const, createdAt: "2026-11-04" };
  const closed: ClosedNativeGroup = { workspaceId: workspace.id, windowId: 1, groupId: 10,
    urls: ["https://example.org/a", "https://example.org/b"], closedAt: Date.now(), eligible: true };
  let open = false;
  const group = { id: 42, windowId: 1, title: workspace.name, color: workspace.color, collapsed: false };
  const tabs = closed.urls.map((url, i) => ({ id: i + 1, groupId: group.id, url }));
  const recent = closed.urls.map((url, i) => ({ lastModified: Math.floor(closed.closedAt / 1000), tab: { url, sessionId: `${i}` } }));
  const restore = vi.fn(async () => { open = true; throw new Error("No active tab."); });
  const api = {
    sessions: { getRecentlyClosed: vi.fn(async () => recent), restore },
    tabs: { query: vi.fn(async () => open ? tabs : []), create: vi.fn(), group: vi.fn() },
    tabGroups: { query: vi.fn(async () => open ? [group] : []), move: vi.fn(async () => ({ ...group, windowId: 1 })) },
  };
  const run = () => restoreNativeGroup(api as unknown as typeof chrome, closed, workspace);
  return { workspace, closed, group, tabs, recent, api, run };
}

describe("最近关闭的原生整组恢复", () => {
  it("No active tab 报错但整组已恢复时成功绑定，只执行一次整组恢复，不创建页面", async () => {
    const f = fixture();
    const result = f.run();
    await vi.advanceTimersByTimeAsync(3500);
    expect(await result).toEqual(f.group);
    expect(f.api.sessions.restore).toHaveBeenCalledExactlyOnceWith();
    expect(f.api.tabs.create).not.toHaveBeenCalled();
    expect(f.api.tabs.group).not.toHaveBeenCalled();
  });

  it.each(["other-page", "old-record", "sidebar-close", "over-limit"])("关闭记录无法准确匹配时不恢复其他会话：%s", async (reason) => {
    const f = fixture();
    if (reason === "other-page") f.recent[0].tab.url = "https://unrelated.org/";
    if (reason === "old-record") f.recent[0].lastModified -= 10;
    if (reason === "sidebar-close") f.closed.eligible = false;
    if (reason === "over-limit") f.closed.urls = Array(26).fill(f.closed.urls[0]);
    expect(await f.run()).toBeUndefined();
    expect(f.api.sessions.restore).not.toHaveBeenCalled();
  });

  it("接口报错且没有实际恢复时允许调用方自动重建，不重试原生恢复", async () => {
    const f = fixture();
    f.api.sessions.restore.mockImplementation(async () => { throw new Error("No active tab."); });
    const result = f.run();
    await vi.advanceTimersByTimeAsync(3500);
    expect(await result).toBeUndefined();
    expect(f.api.sessions.restore).toHaveBeenCalledTimes(1);
  });

  it("查询最近关闭记录失败时允许重建，不调用会话恢复", async () => {
    const f = fixture();
    f.api.sessions.getRecentlyClosed.mockRejectedValue(new Error("session unavailable"));
    expect(await f.run()).toBeUndefined();
    expect(f.api.sessions.restore).not.toHaveBeenCalled();
  });

  it("重复网址按数量匹配，缺页或额外页面不能被误判为完整恢复", async () => {
    const f = fixture();
    f.closed.urls[1] = f.closed.urls[0];
    f.recent[1].tab.url = f.closed.urls[0];
    const rejected = expect(f.run()).rejects.toThrow("未能确认分组已完整恢复");
    await vi.advanceTimersByTimeAsync(3500);
    await rejected;
  });

  it("原生恢复出现在另一窗口时，把已确认的整组移回工作区窗口", async () => {
    const f = fixture();
    f.group.windowId = 2;
    const result = f.run();
    await vi.advanceTimersByTimeAsync(3500);
    expect(await result).toMatchObject({ id: 42, windowId: 1 });
    expect(f.api.tabGroups.move).toHaveBeenCalledWith(42, { windowId: 1, index: -1 });
  });
});
