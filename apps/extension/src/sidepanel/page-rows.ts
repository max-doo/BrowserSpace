import type { Shortcut, Tab } from "../../../../packages/contracts/workspace";

export function pageRows(tabs: Tab[], pinned: Shortcut[]) {
  const remaining = [...tabs];
  const rows = pinned.map((shortcut) => {
    const index = remaining.findIndex((tab) => tab.url === shortcut.url);
    return { shortcut, tab: index < 0 ? undefined : remaining.splice(index, 1)[0] };
  });
  return [...rows, ...remaining.map((tab) => ({ shortcut: undefined, tab }))];
}
