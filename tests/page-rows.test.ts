import { describe, expect, it } from "vitest";
import { pageRows, workspaceRows } from "../apps/extension/src/sidepanel/page-rows";
import type { SavedTab, Shortcut, Tab } from "../packages/contracts/workspace";

const tab = (id: number, url: string, workspaceId = "w"): Tab => ({
  id, url, title: `标签 ${id}`, active: false, loading: false, pinned: false, groupId: 1, workspaceId,
});
const saved = (id: string, workspaceId = "w"): SavedTab => ({
  id, workspaceId, title: id, url: `https://${id}.example/`, active: false,
});
const pin = (id: string, url = `https://${id}.example/`, workspaceId = "w"): Shortcut => ({ id, url, name: id, workspaceId });
const app = (appId: string, workspaceId = "w") => ({ appId, workspaceId });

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
  it("逐页重建后，同网址的剩余待恢复实例继续显示", () => {
    const opened = tab(1, "https://duplicate.example/");
    const pending = { ...saved("pending"), url: opened.url, restoreAsNewGroup: true };
    expect(pageRows([opened], [], [pending])).toEqual([
      { shortcut: undefined, tab: opened }, { savedTab: pending },
    ]);
  });
  it("站内跳转后仍合并到固定入口，主动新开的标签保持独立", () => {
    const pinned = pin("主页", "https://x.com/home");
    const linked = { ...tab(1, "https://x.com/i/grok?conversation=123"), shortcutId: pinned.id };
    const extra = tab(2, pinned.url);
    expect(pageRows([extra, linked], [pinned])).toEqual([
      { shortcut: pinned, tab: linked }, { shortcut: undefined, tab: extra },
    ]);
  });
  it("跳转到另一固定入口的网址时不被该入口抢占", () => {
    const home = pin("主页", "https://x.com/home");
    const grok = pin("Grok", "https://x.com/i/grok");
    const linked = { ...tab(1, home.url), shortcutId: grok.id };
    expect(pageRows([linked], [home, grok])).toEqual([
      { shortcut: home, tab: undefined }, { shortcut: grok, tab: linked },
    ]);
  });
  it("跳转后关闭立即还原固定入口，不显示归档标题或第二次关闭按钮；归档数据仍保留", () => {
    const pinned = pin("主页", "https://x.com/home");
    const archived = { ...saved("归档"), url: "https://x.com/i/grok", shortcutId: pinned.id, shortcutUrl: pinned.url };
    const archives = [archived];
    const linked = { ...tab(1, archived.url), title: "Grok / X", shortcutId: pinned.id };
    expect(pageRows([linked], [pinned])).toEqual([{ shortcut: pinned, tab: linked }]);
    expect(pageRows([], [pinned], archives)).toEqual([{ shortcut: pinned, tab: undefined }]);
    expect(archives).toEqual([archived]);
    const edited = { ...pinned, url: "https://x.com/explore" };
    expect(pageRows([], [edited], [archived])).toEqual([
      { shortcut: edited, tab: undefined }, { savedTab: archived },
    ]);
  });
  it("关闭的固定入口隐藏对应归档，未固定的独立页面仍显示为可移除的待恢复页", () => {
    const pinned = pin("主页", "https://x.com/home");
    const linked = { ...saved("Grok"), url: "https://x.com/i/grok", shortcutId: pinned.id, shortcutUrl: pinned.url };
    const extra = { ...saved("帖子"), url: linked.url, restoreAsNewGroup: true };
    expect(pageRows([], [pinned], [linked, extra])).toEqual([
      { shortcut: pinned, tab: undefined }, { savedTab: extra },
    ]);
    expect(pageRows([tab(1, pinned.url)], [pinned], [{ ...extra, url: pinned.url }])).toEqual([
      { shortcut: pinned, tab: tab(1, pinned.url) }, { savedTab: { ...extra, url: pinned.url } },
    ]);
  });
});

describe("工作区页面行混合排序", () => {
  it("没有显式顺序时固定页在前、本地应用随后、普通标签最后", () => {
    const rows = workspaceRows(
      [tab(1, "https://tab.example/")],
      [pin("A", "https://a.example/"), pin("B", "https://b.example/")],
      [],
      [app("app-1"), app("app-2")],
      "w",
    );
    expect(rows.map((row) => row.kind === "app" ? `app:${row.appId}` : `page:${row.shortcut?.id ?? row.tab?.id}`))
      .toEqual(["page:A", "page:B", "app:app-1", "app:app-2", "page:1"]);
  });

  it("显式顺序可让固定页与本地应用互相穿插，并保留固定页与打开标签的合并", () => {
    const pinned = pin("A", "https://a.example/");
    const rows = workspaceRows(
      [tab(1, pinned.url), tab(2, "https://tab.example/")],
      [pinned, pin("B", "https://b.example/")],
      [],
      [app("app-1"), app("app-2")],
      "w",
      ["app:app-2", "shortcut:A", "app:app-1", "shortcut:B"],
    );
    expect(rows.map((row) => row.kind === "app" ? `app:${row.appId}` : `page:${row.shortcut?.id ?? row.tab?.id}`))
      .toEqual(["app:app-2", "page:A", "app:app-1", "page:B", "page:2"]);
    expect(rows[1]).toEqual({ kind: "page", shortcut: pinned, tab: tab(1, pinned.url) });
  });

  it("加入工作区的应用页面和启动入口分别显示", () => {
    const appTab = { ...tab(1, "http://127.0.0.1:5173/"), appId: "app-1" };
    expect(workspaceRows([appTab], [], [], [app("app-1")], "w"))
      .toEqual([{ kind: "app", appId: "app-1" }, { kind: "page", tab: appTab }]);
    expect(workspaceRows([{ ...appTab, workspaceId: undefined }], [], [], [app("app-1")], "w"))
      .toEqual([{ kind: "app", appId: "app-1" }]);
  });

  it("其他工作区的应用、固定页、标签和待恢复页不会进入当前工作区列表", () => {
    const rows = workspaceRows(
      [tab(1, "https://tab.example/"), tab(2, "https://other-tab.example/", "other")],
      [pin("A"), pin("other", "https://other.example/", "other")],
      [saved("saved-1"), saved("saved-other", "other")],
      [app("app-1"), app("app-2", "other")],
      "w",
    );
    expect(rows.map((row) => row.kind === "app" ? `app:${row.appId}` : `page:${row.shortcut?.id ?? row.tab?.id ?? row.savedTab?.id}`))
      .toEqual(["page:A", "app:app-1", "page:1", "page:saved-1"]);
  });
});
