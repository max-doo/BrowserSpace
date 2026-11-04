import type { AppLink, SavedTab, Shortcut, Tab } from "../../../../packages/contracts/workspace";
import { orderedPageKeys, parsePageKey } from "../../../../packages/contracts/page-order";

type PageRow = { shortcut?: Shortcut; tab?: Tab; savedTab?: SavedTab };
export type WorkspaceRow =
  | ({ kind: "page" } & PageRow)
  | { kind: "app"; appId: string };

export function pageRows(tabs: Tab[], pinned: Shortcut[], saved: SavedTab[] = []): PageRow[] {
  const remaining = [...tabs];
  const remainingSaved = [...saved];
  // 手动打开原组时合并原生归档；按网址重建的剩余归档仍是独立的待打开实例。
  for (const tab of tabs) {
    const index = remainingSaved.findIndex((item) => !item.restoreAsNewGroup && item.url === tab.url);
    if (index >= 0) remainingSaved.splice(index, 1);
  }
  const rows = pinned.map((shortcut) => {
    const index = remaining.findIndex((tab) => tab.shortcutId === shortcut.id);
    const match = index >= 0 ? index : remaining.findIndex((tab) => !tab.shortcutId && tab.url === shortcut.url);
    const savedIndex = remainingSaved.findIndex((tab) => tab.shortcutId === shortcut.id && tab.shortcutUrl === shortcut.url);
    const savedMatch = savedIndex >= 0 ? savedIndex : remainingSaved.findIndex((tab) =>
      !pinned.some((item) => item.id === tab.shortcutId && item.url === tab.shortcutUrl) && tab.url === shortcut.url);
    // 固定入口关闭后恢复为入口本身，不把关联归档当成仍打开的页面。
    // 归档仍保留在后台供显式恢复使用；已打开时，同网址的独立待恢复实例继续显示。
    if (savedMatch >= 0 && (match < 0 || savedIndex >= 0)) remainingSaved.splice(savedMatch, 1);
    return { shortcut, tab: match >= 0 ? remaining.splice(match, 1)[0] : undefined };
  });
  return [...rows, ...remaining.map((tab) => ({ shortcut: undefined, tab })),
    ...remainingSaved.map((savedTab) => ({ savedTab }))];
}

/**
 * 固定页与本地应用共享同一个显式顺序；普通标签和待恢复页保持原有顺序排在后面。
 * 应用关联和固定页都可能因为配置编辑暂时缺失，未知键由 orderedPageKeys 忽略。
 */
export function workspaceRows(
  tabs: Tab[],
  pinned: Shortcut[],
  saved: SavedTab[],
  apps: AppLink[],
  workspaceId: string,
  order: string[] = [],
): WorkspaceRow[] {
  const workspacePinned = pinned.filter((item) => item.workspaceId === workspaceId);
  const page = pageRows(
    // 本地应用管理页是全局标签，即使被手工拖进分组也不作为工作区普通页面。
    tabs.filter((tab) => tab.workspaceId === workspaceId && !tab.appId),
    workspacePinned,
    saved.filter((tab) => tab.workspaceId === workspaceId),
  );
  const rowsByShortcut = new Map(
    page
      .filter((row) => row.shortcut)
      .map((row) => [row.shortcut!.id, row] as const),
  );
  const result: WorkspaceRow[] = [];
  // orderedPageKeys 已去重并覆盖全部固定页，这里每个 shortcut 只会命中一行。
  for (const key of orderedPageKeys(workspacePinned, apps, workspaceId, order)) {
    const parsed = parsePageKey(key);
    if (!parsed) continue;
    if (parsed.kind === "app") {
      result.push({ kind: "app", appId: parsed.id });
      continue;
    }
    const row = rowsByShortcut.get(parsed.id);
    if (row) result.push({ kind: "page", ...row });
  }
  for (const row of page) {
    if (!row.shortcut) result.push({ kind: "page", ...row });
  }
  return result;
}
