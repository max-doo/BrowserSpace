import type { Config, Tab, View } from "../../../../packages/contracts/workspace";

export type GroupBinding = { workspaceId: string; windowId: number; groupId: number };

export function projectWorkspaceView(
  windowId: number,
  config: Config,
  session: { bindings: GroupBinding[]; opened: Record<string, number>; active: Record<string, string> },
  tabs: chrome.tabs.Tab[],
  groups: chrome.tabGroups.TabGroup[],
): Pick<View, "activeId" | "tabs" | "unboundGroups"> & { bindings: GroupBinding[]; opened: Record<string, number> } {
  // 只接受仍存在的本会话绑定，视图组装不负责猜测归属。
  const workspaces = new Set(config.workspaces.map((workspace) => workspace.id));
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const bindings = session.bindings.flatMap((binding) => {
    const group = groupsById.get(binding.groupId);
    return group && workspaces.has(binding.workspaceId) ? [{ ...binding, windowId: group.windowId }] : [];
  });
  const visible = config.workspaces.filter((workspace) => !workspace.hidden);
  const activeId = visible.some((workspace) => workspace.id === session.active[windowId])
    ? session.active[windowId]
    : (visible[0] ?? config.workspaces[0]).id;
  const opened = { ...session.opened };
  const mappedTabs: Tab[] = tabs
    .filter((t) => t.id !== undefined)
    .map((t) => ({
      id: t.id!,
      title: t.title || "新标签页",
      url: t.pendingUrl || t.url || "about:blank",
      favicon: t.favIconUrl,
      active: t.active,
      loading: t.status === "loading",
      pinned: t.pinned,
      groupId: t.groupId,
      lastAccessed: t.lastAccessed,
      appId: Object.entries(opened).find(([key, id]) => key.startsWith(`${windowId}:app:`) && id === t.id)?.[0].slice(`${windowId}:app:`.length),
      workspaceId: bindings.find(
        (b) => b.windowId === windowId && b.groupId === t.groupId,
      )?.workspaceId,
    }));
  // 先保留全部有效的标签关联，再用原网址认领尚未关联的标签，避免同站入口互相抢占。
  for (const shortcut of config.shortcuts) {
    const key = `${windowId}:${shortcut.id}`;
    const tab = mappedTabs.find((item) => item.id === opened[key] && item.workspaceId === shortcut.workspaceId && !item.shortcutId);
    if (tab) tab.shortcutId = shortcut.id;
    else delete opened[key];
  }
  for (const shortcut of config.shortcuts) {
    if (mappedTabs.some((tab) => tab.shortcutId === shortcut.id)) continue;
    const matching = mappedTabs.filter((tab) => tab.workspaceId === shortcut.workspaceId && !tab.shortcutId && tab.url === shortcut.url);
    const tab = matching.find((item) => item.active) || matching[0];
    if (tab) {
      tab.shortcutId = shortcut.id;
      opened[`${windowId}:${shortcut.id}`] = tab.id;
    }
  }
  return {
    activeId,
    bindings,
    opened,
    tabs: mappedTabs,
    unboundGroups: groups
      .filter(
        (g) =>
          g.windowId === windowId &&
          !bindings.some((b) => b.groupId === g.id),
      )
      .map((g) => ({
        id: g.id,
        title: g.title || "未命名分组",
        color: g.color,
        tabCount: tabs.filter((tab) => tab.groupId === g.id).length,
      })),
  };
}
