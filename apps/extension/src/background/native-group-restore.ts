import type { Workspace } from "../../../../packages/contracts/workspace";

export type ClosedNativeGroup = {
  workspaceId: string;
  windowId: number;
  groupId: number;
  urls: string[];
  closedAt: number;
  eligible: boolean;
};

function samePages(left: string[], right: string[]) {
  const a = [...left].sort(), b = [...right].sort();
  return a.length === b.length && a.every((url, i) => url !== "" && url === b[i]);
}

// 只覆盖已验证的“最近关闭整组”路径，不使用单页恢复，也不盲目恢复其他历史记录。
export async function restoreNativeGroup(api: typeof chrome, closed: ClosedNativeGroup, workspace: Workspace) {
  if (!closed.eligible || !closed.urls.length || closed.urls.length > 25 || !api.sessions?.restore) return;
  // 查询失败时还没有执行恢复，可以安全转为按已保存页面重建。
  const recent = await api.sessions.getRecentlyClosed({ maxResults: 25 }).catch(() => []);
  const head = recent.slice(0, closed.urls.length);
  if (head.length !== closed.urls.length || head.some((entry) => !entry.tab?.url ||
      Math.abs(entry.lastModified * 1000 - closed.closedAt) > 2000) ||
      !samePages(head.map((entry) => entry.tab!.url!), closed.urls)) return;
  const before = new Set((await api.tabGroups.query({})).map((group) => group.id));
  const beforeTabs = new Set((await api.tabs.query({})).map((tab) => tab.id));
  try { await api.sessions.restore(); }
  catch { /* Chrome 可能恢复成功后返回 No active tab；仅以实际状态判定，不重试。 */ }
  let candidate: chrome.tabGroups.TabGroup | undefined;
  let stable = 0;
  let changed = false;
  for (let i = 0; i < 15; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const [groups, tabs] = await Promise.all([api.tabGroups.query({}), api.tabs.query({})]);
    changed ||= groups.some((group) => !before.has(group.id)) || tabs.some((tab) => !beforeTabs.has(tab.id));
    const matching = groups.filter((group) => !before.has(group.id) && group.title === workspace.name && group.color === workspace.color &&
      samePages(tabs.filter((tab) => tab.groupId === group.id).map((tab) => tab.pendingUrl || tab.url || ""), closed.urls));
    if (matching.length === 1) {
      stable = candidate?.id === matching[0].id ? stable + 1 : 0;
      candidate = matching[0];
      if (stable >= 2) {
        if (candidate.windowId !== closed.windowId)
          candidate = await api.tabGroups.move(candidate.id, { windowId: closed.windowId, index: -1 });
        return candidate;
      }
    } else { candidate = undefined; stable = 0; }
  }
  // 完全没有恢复页面时由调用方自动重建；有部分结果时禁止叠加另一份页面。
  if (!changed) return;
  throw new Error("未能确认分组已完整恢复，请检查浏览器中的页面。此次没有重复恢复或另建分组。");
}
