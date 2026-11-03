import { describe, expect, it } from "vitest";
import { pageRows } from "../apps/extension/src/sidepanel/page-rows";
import type { Shortcut, Tab } from "../packages/contracts/workspace";

const tab = (id: number, url: string): Tab => ({
  id, url, title: `标签 ${id}`, active: false, loading: false, pinned: false, groupId: 1,
});
const pin = (id: string, url: string): Shortcut => ({ id, url, name: id, workspaceId: "w" });

describe("固定页面与打开的标签", () => {
  it("同一网址合并为一行；关闭标签后保留固定入口", () => {
    const pinned = pin("固定", "https://example.org/");
    expect(pageRows([tab(1, pinned.url)], [pinned])).toEqual([{ shortcut: pinned, tab: tab(1, pinned.url) }]);
    expect(pageRows([], [pinned])).toEqual([{ shortcut: pinned, tab: undefined }]);
    expect(pageRows([tab(1, pinned.url)], [])).toEqual([{ shortcut: undefined, tab: tab(1, pinned.url) }]);
  });
  it("相同网址的多个标签只与一个固定入口合并", () => {
    const pinned = pin("固定", "https://example.org/");
    const rows = pageRows([tab(1, pinned.url), tab(2, pinned.url)], [pinned]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ shortcut: pinned, tab: tab(1, pinned.url) });
    expect(rows[1]).toEqual({ shortcut: undefined, tab: tab(2, pinned.url) });
  });
});
