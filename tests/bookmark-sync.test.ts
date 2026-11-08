import { describe, expect, it, vi } from "vitest";
import { BookmarkSync } from "../apps/extension/src/background/bookmark-sync";
import { colors, type Config } from "../packages/contracts/workspace";

function fixture() {
  type Node = { id: string; title: string; parentId?: string; url?: string; folderType?: "bookmarks-bar"; children?: Node[] };
  const bar: Node = { id: "1", title: "书签栏", parentId: "0", folderType: "bookmarks-bar", children: [] };
  const root: Node = { id: "0", title: "root", children: [bar] };
  const nodes = new Map<string, Node>([[root.id, root], [bar.id, bar]]);
  const storage: Record<string, unknown> = {};
  let next = 2;
  const api = {
    storage: { local: {
      get: async (key: string) => ({ [key]: structuredClone(storage[key]) }),
      set: async (values: Record<string, unknown>) => { Object.assign(storage, structuredClone(values)); },
    } },
    bookmarks: {
      get: async (id: string) => { const node = nodes.get(id); if (!node) throw Error("missing"); return [structuredClone(node)]; },
      getTree: async () => [structuredClone(root)],
      create: async (input: { parentId?: string; title: string; url?: string }) => {
        const parent = nodes.get(input.parentId ?? "0")!;
        const node: Node = { id: String(next++), parentId: parent.id, title: input.title, ...(input.url ? { url: input.url } : { children: [] }) };
        parent.children!.push(node); nodes.set(node.id, node); return structuredClone(node);
      },
      update: async (id: string, changes: { title?: string; url?: string }) => { const node = nodes.get(id)!; Object.assign(node, changes); return structuredClone(node); },
      move: async (id: string, dest: { parentId: string }) => {
        const node = nodes.get(id)!; const old = nodes.get(node.parentId!)!;
        old.children = old.children!.filter((child) => child.id !== id);
        node.parentId = dest.parentId; nodes.get(dest.parentId)!.children!.push(node); return structuredClone(node);
      },
      remove: async (id: string) => { const node = nodes.get(id)!; const parent = nodes.get(node.parentId!)!; parent.children = parent.children!.filter((child) => child.id !== id); nodes.delete(id); },
      removeTree: async (id: string) => {
        const removeSubtree = (nodeId: string) => {
          const n = nodes.get(nodeId);
          if (!n) return;
          for (const child of n.children ?? []) removeSubtree(child.id);
          nodes.delete(nodeId);
        };
        const node = nodes.get(id)!;
        const parent = nodes.get(node.parentId!)!;
        parent.children = parent.children!.filter((child) => child.id !== id);
        removeSubtree(id);
      },
    },
  };
  const config: Config = { version: 1, workspaces: [
    { id: "a", name: "工作", color: "blue", createdAt: "" },
    { id: "b", name: "学习", color: "red", createdAt: "" },
  ], shortcuts: [{ id: "s", workspaceId: "a", name: "示例", url: "https://example.org/" }], apps: [], settings: { autoGroup: false } };
  return { api, root: bar, treeRoot: root, nodes, storage, config, sync: new BookmarkSync(api as unknown as typeof chrome) };
}

describe("browser bookmark synchronization", () => {
  it("migrates favorites once, updates and moves the linked bookmark, then removes only that bookmark", async () => {
    const f = fixture();
    await f.sync.migrate(f.config); await f.sync.migrate(f.config);
    const root = f.root, folder = root.children![0], bookmark = folder.children![0];
    expect([folder.title, bookmark.title]).toEqual(["工作", "示例"]);
    expect(folder.children).toHaveLength(1);
    const updated = { ...f.config.shortcuts[0], workspaceId: "b", name: "新名称" };
    await f.sync.put(updated, f.config.workspaces[1]);
    expect(folder.children).toHaveLength(0);
    expect(root.children![1].children![0]).toMatchObject({ id: bookmark.id, title: "新名称" });
    await f.sync.remove("s");
    expect(root.children![1].children).toHaveLength(0);
    expect(root.children).toHaveLength(2);
  });
  it("reflects browser edits, additions and deletions in the matching workspace", async () => {
    const f = fixture(); await f.sync.migrate(f.config);
    const folder = f.root.children![0], bookmark = folder.children![0];
    await f.api.bookmarks.update(bookmark.id, { title: "浏览器修改", url: "https://example.org/new" });
    await f.api.bookmarks.create({ parentId: folder.id, title: "新书签", url: "https://other.example/" });
    expect(await f.sync.reconcile(f.config)).toBe(true);
    expect(f.config.shortcuts).toHaveLength(2);
    expect(f.config.shortcuts[0]).toMatchObject({ name: "浏览器修改", url: "https://example.org/new" });
    await f.api.bookmarks.remove(bookmark.id);
    await f.sync.reconcile(f.config);
    expect(f.config.shortcuts.map((s) => s.name)).toEqual(["新书签"]);
  });
  it("moves an imported bookmark into the managed folder without copying it", async () => {
    const f = fixture(); await f.sync.migrate(f.config);
    const target = f.root.children![0];
    const source = await f.api.bookmarks.create({ parentId: f.root.id, title: "原目录" });
    const imported = await f.api.bookmarks.create({ parentId: source.id, title: "资料", url: "https://docs.example/" });
    await f.sync.importBookmarks(f.config.workspaces[0], [imported.id], f.config);
    expect(f.config.shortcuts).toHaveLength(2);
    expect(f.root.children!.find((n) => n.id === source.id)!.children).toHaveLength(0);
    expect(target.children!.map((n) => n.id)).toContain(imported.id);
  });
  it("renames linked folders, including legacy folders and folders moved by the user", async () => {
    const f = fixture(); await f.sync.migrate(f.config);
    const folder = f.root.children![0];
    const dest = await f.api.bookmarks.create({ parentId: f.root.id, title: "用户目录" });
    await f.api.bookmarks.move(folder.id, { parentId: dest.id });
    await f.sync.renameFolder("a", "项目");
    expect(f.nodes.get(folder.id)?.title).toBe("项目");
    const state = f.storage.bookmarkLinks as { managedFolders: Record<string, string> };
    delete state.managedFolders.a;
    f.storage.bookmarkLinks = state;
    await f.sync.renameFolder("a", "新名称");
    expect(f.nodes.get(folder.id)?.title).toBe("新名称");
  });
  it("creates its own folder even when an unrelated folder has the same name", async () => {
    const f = fixture();
    const existing = await f.api.bookmarks.create({ parentId: f.root.id, title: "工作" });
    await f.sync.migrate(f.config);
    expect(f.root.children).toHaveLength(2);
    expect(f.root.children![0].id).toBe(existing.id);
    expect(f.root.children![1].children![0].url).toBe("https://example.org/");
  });
  it("keeps favorites when a folder disappears and recreates it on request", async () => {
    const f = fixture(); await f.sync.migrate(f.config);
    const removed = f.root.children![0];
    for (const node of removed.children ?? []) f.nodes.delete(node.id);
    f.nodes.delete(removed.id); f.root.children = [];
    await f.sync.reconcile(f.config); await f.sync.migrate(f.config);
    expect(f.config.shortcuts).toHaveLength(1);
    expect(f.root.children).toHaveLength(0);
    await f.sync.restoreFolder(f.config.workspaces[0], f.config);
    expect(f.root.children![0].title).toBe("工作");
    expect(f.root.children![0].children![0].url).toBe("https://example.org/");
  });
  it("never replaces an existing linked folder when restoring", async () => {
    const f = fixture(); await f.sync.migrate(f.config);
    await expect(f.sync.restoreFolder(f.config.workspaces[0], f.config)).rejects.toThrow("仍然存在");
  });
  it("reports rename failures rather than claiming success", async () => {
    const f = fixture(); await f.sync.migrate(f.config);
    vi.spyOn(f.api.bookmarks, "update").mockRejectedValueOnce(new Error("update failed"));
    await expect(f.sync.renameFolder("a", "新名称")).rejects.toThrow("update failed");
    expect(f.root.children![0].title).toBe("工作");
  });
  it("restores selected folders as workspaces without moving or copying bookmarks", async () => {
    const f = fixture();
    const folder = await f.api.bookmarks.create({ parentId: f.root.id, title: "以前的工作" });
    const bookmark = await f.api.bookmarks.create({ parentId: folder.id, title: "资料", url: "https://docs.example/" });
    await f.api.bookmarks.create({ parentId: folder.id, title: "重复", url: "https://docs.example/" });
    await f.api.bookmarks.create({ parentId: folder.id, title: "不支持", url: "chrome://settings/" });
    const nested = await f.api.bookmarks.create({ parentId: folder.id, title: "下级文件夹" });
    await f.api.bookmarks.create({ parentId: nested.id, title: "另一个", url: "https://nested.example/" });
    await f.sync.restoreWorkspaces(f.config, [folder.id]);
    const saved = f.storage.config as Config;
    const workspace = saved.workspaces.find((item) => item.name === "以前的工作")!;
    expect(colors.includes(workspace.color)).toBe(true);
    expect(saved.shortcuts.filter((item) => item.workspaceId === workspace.id)).toMatchObject([{ name: "资料", url: "https://docs.example/" }]);
    const links = f.storage.bookmarkLinks as { folders: Record<string, string>; bookmarks: Record<string, string>; managedFolders?: Record<string, string> };
    expect(links.folders[workspace.id]).toBe(folder.id);
    expect(links.bookmarks[saved.shortcuts.find((item) => item.workspaceId === workspace.id)!.id]).toBe(bookmark.id);
    expect(links.managedFolders?.[workspace.id]).toBeUndefined();
    expect(f.nodes.get(bookmark.id)?.parentId).toBe(folder.id);
    await f.sync.renameFolder(workspace.id, "变更名称");
    expect(f.nodes.get(folder.id)?.title).toBe("变更名称");
  });
  it("deletes folder and bookmarks when removeWorkspace is called with deleteBookmarkTree: true", async () => {
    const f = fixture();
    await f.sync.migrate(f.config);
    const folder = f.root.children![0];
    const bookmark = folder.children![0];
    expect(f.nodes.has(folder.id)).toBe(true);
    expect(f.nodes.has(bookmark.id)).toBe(true);

    await f.sync.removeWorkspace("a", true, ["s"]);
    expect(f.nodes.has(folder.id)).toBe(false);
    expect(f.nodes.has(bookmark.id)).toBe(false);
    expect(f.root.children?.some((child) => child.id === folder.id)).toBe(false);

    const links = (f.storage.bookmarkLinks as { folders: Record<string, string>; bookmarks: Record<string, string> });
    expect(links.folders["a"]).toBeUndefined();
    expect(links.bookmarks["s"]).toBeUndefined();
  });

  it("preserves folder and bookmarks but unbinds links when removeWorkspace is called with deleteBookmarkTree: false", async () => {
    const f = fixture();
    await f.sync.migrate(f.config);
    const folder = f.root.children![0];
    const bookmark = folder.children![0];

    await f.sync.removeWorkspace("a", false, ["s"]);
    expect(f.nodes.has(folder.id)).toBe(true);
    expect(f.nodes.has(bookmark.id)).toBe(true);

    const links = (f.storage.bookmarkLinks as { folders: Record<string, string>; bookmarks: Record<string, string> });
    expect(links.folders["a"]).toBeUndefined();
    expect(links.bookmarks["s"]).toBeUndefined();
  });

  it("assigns distinct random colors when restoring multiple workspaces from bookmarks in batch", async () => {
    const f = fixture();
    const folder1 = await f.api.bookmarks.create({ parentId: f.root.id, title: "书签工作区1" });
    const folder2 = await f.api.bookmarks.create({ parentId: f.root.id, title: "书签工作区2" });
    const folder3 = await f.api.bookmarks.create({ parentId: f.root.id, title: "书签工作区3" });
    const folder4 = await f.api.bookmarks.create({ parentId: f.root.id, title: "书签工作区4" });

    await f.sync.restoreWorkspaces(f.config, [folder1.id, folder2.id, folder3.id, folder4.id]);
    const saved = f.storage.config as Config;
    const restored = saved.workspaces.filter((w) => w.name.startsWith("书签工作区"));
    expect(restored).toHaveLength(4);

    const restoredColors = restored.map((w) => w.color);
    for (const c of restoredColors) {
      expect(colors.includes(c)).toBe(true);
    }
    expect(new Set(restoredColors).size).toBe(4);
    expect(restoredColors).not.toContain("blue");
    expect(restoredColors).not.toContain("red");
  });

  it("rejects restoring a folder already linked to a workspace", async () => {
    const f = fixture(); await f.sync.migrate(f.config);
    await expect(f.sync.restoreWorkspaces(f.config, [f.root.children![0].id])).rejects.toThrow("已关联工作区");
  });

});
