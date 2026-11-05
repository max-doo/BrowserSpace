import type { SavedTab } from "../../../../packages/contracts/workspace";

type ArchivedPage = Omit<SavedTab, "id" | "workspaceId" | "restoreAsNewGroup">;

export function captureNativeArchive(
  previous: SavedTab[],
  workspaceId: string,
  windowId: number,
  pages: (ArchivedPage & { id: number })[],
  opened: Record<string, number>,
): SavedTab[] {
  const captured = pages.map(({ id: tabId, ...page }) => ({
    ...page,
    id: previous.find((tab) => tab.workspaceId === workspaceId &&
      opened[`${windowId}:saved:${tab.id}`] === tabId)?.id ?? crypto.randomUUID(),
    workspaceId,
  }));
  const capturedIds = new Set(captured.map((tab) => tab.id));
  return [
    ...previous.filter((tab) => !capturedIds.has(tab.id)).map((tab) =>
      // 只有最新一批可以走 Chrome 的最近关闭恢复，其余条目是独立的待打开实例。
      tab.workspaceId === workspaceId ? { ...tab, restoreAsNewGroup: true } : tab),
    ...captured,
  ];
}
