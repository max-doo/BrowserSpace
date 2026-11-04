import type { SavedTab, Shortcut, Tab } from "../../../../packages/contracts/workspace";

type PageRow = { shortcut?: Shortcut; tab?: Tab; savedTab?: SavedTab };

export function pageRows(tabs: Tab[], pinned: Shortcut[], saved: SavedTab[] = []): PageRow[] {
  const remaining = [...tabs];
  const remainingSaved = [...saved];
  // 恢复中途失败时，已重开的标签与保存条目仍是同一行。
  for (const tab of tabs) {
    const index = remainingSaved.findIndex((item) => item.url === tab.url);
    if (index >= 0) remainingSaved.splice(index, 1);
  }
  const rows = pinned.map((shortcut) => {
    const index = remaining.findIndex((tab) => tab.url === shortcut.url);
    if (index >= 0) return { shortcut, tab: remaining.splice(index, 1)[0] };
    const savedIndex = remainingSaved.findIndex((tab) => tab.url === shortcut.url);
    return { shortcut, tab: undefined, ...(savedIndex < 0 ? {} : { savedTab: remainingSaved.splice(savedIndex, 1)[0] }) };
  });
  return [...rows, ...remaining.map((tab) => ({ shortcut: undefined, tab })),
    ...remainingSaved.map((savedTab) => ({ savedTab }))];
}
