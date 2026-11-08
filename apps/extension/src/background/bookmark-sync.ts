import type { Config, Shortcut, Workspace } from "../../../../packages/contracts/workspace";
import { allocateRandomColors, validUrl, validateConfig } from "../../../../packages/contracts/workspace";

type Links = { root?: string; folders: Record<string, string>; bookmarks: Record<string, string>; managedFolders?: Record<string, string> };

// Browser-specific IDs stay outside exported workspace configurations.
export class BookmarkSync {
  constructor(private api: typeof chrome) {}
  private async links(): Promise<Links> {
    const value = (await this.api.storage.local.get("bookmarkLinks")).bookmarkLinks as Links | undefined;
    return value ?? { folders: {}, bookmarks: {} };
  }
  private async save(links: Links) { await this.api.storage.local.set({ bookmarkLinks: links }); }
  private async node(id?: string) {
    if (!id) return undefined;
    try { return (await this.api.bookmarks.get(id))[0]; } catch { return undefined; }
  }
  private async folder(workspace: Workspace, links: Links): Promise<string> {
    const folderId = links.folders[workspace.id];
    const existing = await this.node(folderId);
    if (existing && !existing.url && !existing.unmodifiable) return existing.id;
    if (folderId) throw new Error("关联的书签文件夹已不存在或不可修改，请先恢复书签文件夹");
    const [root] = await this.api.bookmarks.getTree();
    const roots = root?.children ?? [];
    // folderType is available since Chrome 134; older Chrome uses the built-in bar ID.
    const bar = roots.find((node) => node.folderType === "bookmarks-bar" && !node.unmodifiable) ??
      roots.find((node) => node.id === "1" && !node.url && !node.unmodifiable);
    if (!bar) throw new Error("无法找到可用的书签栏，请检查浏览器书签设置");
    const folder = await this.api.bookmarks.create({ parentId: bar.id, title: workspace.name });
    links.folders[workspace.id] = folder.id;
    (links.managedFolders ??= {})[workspace.id] = folder.id;
    await this.save(links);
    return folder.id;
  }
  async renameFolder(workspaceId: string, name: string): Promise<{ id: string; previous: string } | undefined> {
    const links = await this.links();
    const id = links.folders[workspaceId];
    if (!id) return;
    const folder = await this.node(id);
    if (!folder || folder.url || folder.unmodifiable) throw new Error("关联的书签文件夹已不存在或不可修改，请先恢复书签文件夹");
    if (folder.title === name) return;
    await this.api.bookmarks.update(id, { title: name });
    return { id, previous: folder.title };
  }
  async linkedFolderName(id: string): Promise<{ workspaceId: string; name: string } | undefined> {
    const links = await this.links();
    const workspaceId = Object.keys(links.folders).find((key) => links.folders[key] === id);
    if (!workspaceId) return;
    const folder = await this.node(id);
    if (!folder || folder.url) return;
    return { workspaceId, name: folder.title.trim().slice(0, 60) || "未命名工作区" };
  }
  async restoreFolder(workspace: Workspace, config: Config) {
    const links = await this.links();
    const oldId = links.folders[workspace.id];
    if (oldId && await this.node(oldId)) throw new Error("原书签文件夹仍然存在，请检查是否可以修改");
    // Keep links to bookmarks moved elsewhere; only recreate missing bookmarks.
    for (const shortcut of config.shortcuts.filter((s) => s.workspaceId === workspace.id)) {
      if (links.bookmarks[shortcut.id] && !await this.node(links.bookmarks[shortcut.id])) delete links.bookmarks[shortcut.id];
    }
    delete links.folders[workspace.id];
    if (links.managedFolders) delete links.managedFolders[workspace.id];
    await this.folder(workspace, links);
    await this.migrate(config);
  }
  async restoreWorkspaces(config: Config, ids: string[]) {
    const links = await this.links();
    const [root] = await this.api.bookmarks.getTree();
    const nodes = new Map<string, chrome.bookmarks.BookmarkTreeNode>();
    const visit = (node: chrome.bookmarks.BookmarkTreeNode) => { nodes.set(node.id, node); node.children?.forEach(visit); };
    if (root) visit(root);
    const idsToRestore = [...new Set(ids)];
    if (config.workspaces.length + idsToRestore.length > 100) throw new Error("工作区数量已达上限");
    const activeFolders = new Set(config.workspaces.map((w) => links.folders[w.id]).filter(Boolean));
    const activeBookmarks = new Set(config.shortcuts.map((s) => links.bookmarks[s.id]).filter(Boolean));
    const assignedColors = allocateRandomColors(idsToRestore.length, config.workspaces.map((w) => w.color));
    for (let i = 0; i < idsToRestore.length; i++) {
      const id = idsToRestore[i];
      const folder = nodes.get(id);
      if (!folder || folder.url || folder.parentId === undefined || folder.parentId === root?.id || folder.unmodifiable)
        throw new Error("书签文件夹不存在或不可修改，请刷新后重试");
      if (activeFolders.has(folder.id)) throw new Error("所选文件夹已关联工作区，请刷新后重试");
      const workspace: Workspace = { id: crypto.randomUUID(), name: folder.title.trim().slice(0, 60) || "未命名工作区", color: assignedColors[i], createdAt: new Date().toISOString() };
      const urls = new Set<string>();
      for (const node of folder.children ?? []) {
        if (!node.url || activeBookmarks.has(node.id)) continue;
        try {
          const url = validUrl(node.url);
          if (urls.has(url)) continue;
          urls.add(url);
          const shortcut: Shortcut = { id: crypto.randomUUID(), workspaceId: workspace.id, name: node.title.trim().slice(0, 200) || new URL(url).hostname, url };
          config.shortcuts.push(shortcut);
          links.bookmarks[shortcut.id] = node.id;
          activeBookmarks.add(node.id);
        } catch { /* Unsupported bookmark URLs remain in the browser. */ }
      }
      config.workspaces.push(workspace);
      links.folders[workspace.id] = folder.id;
      activeFolders.add(folder.id);
    }
    // Store the configuration and associations together; restoring never writes to bookmarks.
    await this.api.storage.local.set({ config: validateConfig(config), bookmarkLinks: links });
  }
  async importBookmarks(workspace: Workspace, ids: string[], config: Config) {
    const links = await this.links();
    const parentId = await this.folder(workspace, links);
    const alreadyLinked = new Set(Object.values(links.bookmarks));
    const pending: { node: chrome.bookmarks.BookmarkTreeNode; shortcut: Shortcut }[] = [];
    const urls = new Set(config.shortcuts.filter((s) => s.workspaceId === workspace.id).map((s) => s.url));
    for (const id of new Set(ids)) {
      const node = await this.node(id);
      if (!node?.url || node.unmodifiable || alreadyLinked.has(id)) continue;
      try {
        const url = validUrl(node.url);
        if (urls.has(url)) continue;
        urls.add(url);
        pending.push({ node, shortcut: { id: crypto.randomUUID(), workspaceId: workspace.id, name: node.title.trim().slice(0, 200) || new URL(url).hostname, url } });
      } catch { /* Unsupported bookmark URL. */ }
    }
    if (config.shortcuts.length + pending.length > 2000) throw new Error("收藏页面数量已达上限");
    const moved: chrome.bookmarks.BookmarkTreeNode[] = [];
    try {
      for (const item of pending) {
        if (item.node.parentId !== parentId) {
          await this.api.bookmarks.move(item.node.id, { parentId });
          moved.push(item.node);
        }
        config.shortcuts.push(item.shortcut);
        links.bookmarks[item.shortcut.id] = item.node.id;
      }
      await this.save(links);
    } catch (error) {
      for (const node of moved.reverse()) if (node.parentId) await this.api.bookmarks.move(node.id, { parentId: node.parentId, index: node.index }).catch(() => undefined);
      throw error;
    }
  }

  async put(shortcut: Shortcut, workspace: Workspace) {
    const links = await this.links();
    const parentId = await this.folder(workspace, links);
    const bookmark = await this.node(links.bookmarks[shortcut.id]);
    if (bookmark?.url) {
      if (bookmark.title !== shortcut.name || bookmark.url !== shortcut.url)
        await this.api.bookmarks.update(bookmark.id, { title: shortcut.name, url: shortcut.url });
      if (bookmark.parentId !== parentId) await this.api.bookmarks.move(bookmark.id, { parentId });
    } else {
      const created = await this.api.bookmarks.create({ parentId, title: shortcut.name, url: shortcut.url });
      links.bookmarks[shortcut.id] = created.id;
      await this.save(links);
    }
  }
  async removeWorkspace(workspaceId: string, deleteBookmarkTree: boolean, shortcutIds: string[] = []) {
    const links = await this.links();
    const folderId = links.folders[workspaceId];
    if (deleteBookmarkTree && folderId) {
      const folder = await this.node(folderId);
      if (folder && !folder.url && !folder.unmodifiable) {
        if ("removeTree" in this.api.bookmarks && typeof this.api.bookmarks.removeTree === "function") {
          await this.api.bookmarks.removeTree(folderId);
        } else {
          await this.api.bookmarks.remove(folderId);
        }
      }
    }
    delete links.folders[workspaceId];
    if (links.managedFolders) delete links.managedFolders[workspaceId];
    for (const sid of shortcutIds) {
      delete links.bookmarks[sid];
    }
    await this.save(links);
  }
  async remove(id: string) {
    const links = await this.links();
    const bookmark = await this.node(links.bookmarks[id]);
    if (bookmark?.url) await this.api.bookmarks.remove(bookmark.id);
    delete links.bookmarks[id];
    await this.save(links);
  }
  async migrate(config: Config) {
    const links = await this.links();
    for (const shortcut of config.shortcuts) {
      const linkedFolder = links.folders[shortcut.workspaceId] ? await this.node(links.folders[shortcut.workspaceId]) : undefined;
      if (!links.bookmarks[shortcut.id] && (!links.folders[shortcut.workspaceId] || (linkedFolder && !linkedFolder.url && !linkedFolder.unmodifiable))) {
        const workspace = config.workspaces.find((w) => w.id === shortcut.workspaceId);
        if (workspace) await this.put(shortcut, workspace);
      }
    }
  }
  async reconcile(config: Config): Promise<boolean> {
    const links = await this.links();
    const tree = await this.api.bookmarks.getTree();
    const nodes = new Map<string, chrome.bookmarks.BookmarkTreeNode>();
    const visit = (node: chrome.bookmarks.BookmarkTreeNode) => { nodes.set(node.id, node); node.children?.forEach(visit); };
    tree.forEach(visit);
    let changed = false;
    for (const shortcut of [...config.shortcuts]) {
      const id = links.bookmarks[shortcut.id];
      if (!id) continue;
      const node = nodes.get(id);
      if (!nodes.has(links.folders[shortcut.workspaceId])) continue;
      if (!node?.url) {
        config.shortcuts = config.shortcuts.filter((s) => s.id !== shortcut.id);
        delete links.bookmarks[shortcut.id];
        changed = true;
        continue;
      }
      const workspaceId = Object.keys(links.folders).find((key) => links.folders[key] === node.parentId && config.workspaces.some((w) => w.id === key));
      try {
        const url = validUrl(node.url);
        const target = workspaceId ?? shortcut.workspaceId;
        if (!config.shortcuts.some((s) => s.id !== shortcut.id && s.workspaceId === target && s.url === url)) {
          const name = node.title.trim().slice(0, 200) || new URL(url).hostname;
          if (shortcut.name !== name || shortcut.url !== url || shortcut.workspaceId !== target) {
            Object.assign(shortcut, { name, url, workspaceId: target }); changed = true;
          }
        }
      } catch { /* Unsupported browser URLs remain in Chrome only. */ }
    }
    for (const workspace of config.workspaces) {
      const folder = nodes.get(links.folders[workspace.id]);
      if (!folder) continue;
      for (const node of folder.children ?? []) {
        if (!node.url || Object.values(links.bookmarks).includes(node.id) || config.shortcuts.length >= 2000) continue;
        try {
          const url = validUrl(node.url);
          if (config.shortcuts.some((s) => s.workspaceId === workspace.id && s.url === url)) continue;
          const shortcut: Shortcut = { id: crypto.randomUUID(), workspaceId: workspace.id, name: node.title.trim().slice(0, 200) || new URL(url).hostname, url };
          config.shortcuts.push(shortcut); links.bookmarks[shortcut.id] = node.id; changed = true;
        } catch { /* Ignore unsupported URLs. */ }
      }
    }
    await this.save(links);
    return changed;
  }
}
