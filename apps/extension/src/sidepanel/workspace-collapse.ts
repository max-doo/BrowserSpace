import type { View } from "../../../../packages/contracts/workspace";

export function computeSmartCollapse(view: View): {
  collapsedWorkspaces: string[];
  appsCollapsed: boolean;
} {
  const hasRunningApps = view.tabs.some((t) => Boolean(t.appId));
  const hasAnyTabs = view.tabs.some((t) => Boolean(t.workspaceId));
  const activeWsId = view.tabs.find((t) => t.active)?.workspaceId ?? view.activeId;

  const inactiveWorkspaceIds = view.config.workspaces
    .filter((w) => !w.hidden)
    .filter((w) => {
      const hasTabs = view.tabs.some((t) => t.workspaceId === w.id);
      if (hasTabs) return false;
      if (!hasAnyTabs && w.id === activeWsId) return false;
      return true;
    })
    .map((w) => w.id);

  return {
    collapsedWorkspaces: inactiveWorkspaceIds,
    appsCollapsed: !hasRunningApps,
  };
}

export function toggleWorkspaceCollapse(collapsed: string[], workspaceId: string): string[] {
  return collapsed.includes(workspaceId)
    ? collapsed.filter((id) => id !== workspaceId)
    : [...collapsed, workspaceId];
}

export function expandActiveWorkspace(collapsed: string[], activeWorkspaceId: string): string[] {
  return collapsed.filter((id) => id !== activeWorkspaceId);
}
