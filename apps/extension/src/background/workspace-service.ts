import {
  type Action,
  type Config,
  type SavedTab,
  type View,
  validUrl,
  validateConfig,
} from "../../../../packages/contracts/workspace";
import { movePageKey, orderedPageKeys, parsePageKey } from "../../../../packages/contracts/page-order";
import { resolveLanguage } from "../i18n";
import { restoreNativeGroup, type ClosedNativeGroup } from "./native-group-restore";
import { captureNativeArchive } from "./workspace-archive";
import { projectWorkspaceView, type GroupBinding } from "./workspace-view";
import { BookmarkSync } from "./bookmark-sync";

type Session = {
  bindings: GroupBinding[];
  active: Record<string, string>;
  recent: Record<string, number>;
  opened: Record<string, number>;
  closedGroups: Record<string, ClosedNativeGroup>;
};
type GroupSnapshot = {
  workspaceId: string;
  groupId: number;
  windowId: number;
  idsValid: boolean;
  tabs: { id: number; url: string; title?: string; favicon?: string; active?: boolean; shortcutId?: string; shortcutUrl?: string }[];
};
const initialSession = (): Session => ({
  bindings: [],
  active: {},
  recent: {},
  opened: {},
  closedGroups: {},
});
export class WorkspaceService {
  constructor(private api: typeof chrome) {}
  async syncBookmarkFolderName(id: string) {
    const linked = await new BookmarkSync(this.api).linkedFolderName(id);
    if (!linked) return false;
    const config = await this.config();
    const workspace = config.workspaces.find((item) => item.id === linked.workspaceId);
    if (!workspace || workspace.name === linked.name) return false;
    const session = await this.session();
    for (const binding of session.bindings.filter((item) => item.workspaceId === workspace.id))
      await this.api.tabGroups.update(binding.groupId, { title: linked.name });
    workspace.name = linked.name;
    await this.save(config, session);
    return true;
  }
  async reconcileBookmarks() {
    const config = await this.config();
    const before = new Map(config.shortcuts.map((s) => [s.id, { url: s.url, workspaceId: s.workspaceId }]));
    if (await new BookmarkSync(this.api).reconcile(config)) {
      const session = await this.session();
      for (const key of Object.keys(session.opened)) {
        const id = key.slice(key.indexOf(":") + 1);
        const old = before.get(id), current = config.shortcuts.find((s) => s.id === id);
        if (old && (!current || old.url !== current.url || old.workspaceId !== current.workspaceId)) delete session.opened[key];
      }
      await this.save(config, session);
      return true;
    }
    return false;
  }
  async tabClosed(tabId: number, windowId: number) {
    if (!this.api.storage?.local || !this.api.storage?.session) return;
    const config = await this.config();
    const session = await this.session();
    const local = await this.api.storage.local.get("groupSnapshots");
    const snapshots = (local.groupSnapshots || []) as GroupSnapshot[];
    const snapshot = snapshots.find((s) => s.idsValid && s.windowId === windowId && s.tabs.some((t) => t.id === tabId));
    if (snapshot) {
      const remaining = await this.api.tabs.query({ windowId });
      const remainingInGroup = remaining.filter((t) => t.groupId === snapshot.groupId && t.id !== tabId);
      if (remainingInGroup.length > 0) {
        snapshot.tabs = snapshot.tabs.filter((t) => t.id !== tabId);
        await this.api.storage.local.set({ groupSnapshots: snapshots });
        return;
      }
      const key = `${windowId}:${snapshot.workspaceId}`;
      const initiatedBySidebar = session.closedGroups[key]?.groupId === snapshot.groupId && session.closedGroups[key]?.eligible === false;
      const workspace = config.workspaces.find((w) => w.id === snapshot.workspaceId);
      const isSingleTabClose = snapshot.tabs.length <= 1;
      const clearPages = workspace?.hidden ? false : (isSingleTabClose || config.settings.clearPagesOnGroupClose !== false);
      if (!initiatedBySidebar && clearPages) {
        // 浏览器中最后一页被手动关闭会移除 Chrome 分组，单页关闭不应被当作整组归档。
        session.closedGroups[key] = {
          workspaceId: snapshot.workspaceId,
          windowId,
          groupId: snapshot.groupId,
          urls: [],
          closedAt: Date.now(),
          eligible: false,
        };
        const currentSaved = await this.savedTabs();
        const savedTabs = currentSaved.filter((saved) => saved.workspaceId !== snapshot.workspaceId);
        await this.api.storage.local.set({ savedTabs, closedGroups: session.closedGroups });
        await this.api.storage.session.set({ runtime: session });
      }
      return;
    }
    // 若 Chrome 先触发了 tabGroups.onRemoved（removeGroup 已先执行并移除了 groupSnapshots），
    // 检查当前窗口刚刚生成的单页关闭记录并清理因此产生的归档残留。
    for (const [key, closed] of Object.entries(session.closedGroups)) {
      if (closed.windowId === windowId && closed.urls.length <= 1 && Math.abs(Date.now() - closed.closedAt) < 5000) {
        const workspace = config.workspaces.find((w) => w.id === closed.workspaceId);
        if (!workspace?.hidden) {
          delete session.closedGroups[key];
          const currentSaved = await this.savedTabs();
          const savedTabs = currentSaved.filter((saved) => saved.workspaceId !== closed.workspaceId);
          await this.api.storage.local.set({ savedTabs, closedGroups: session.closedGroups });
          await this.api.storage.session.set({ runtime: session });
        }
      }
    }
  }
  async invalidateGroupIds() {
    const snapshots = ((await this.api.storage.local.get("groupSnapshots")).groupSnapshots || []) as GroupSnapshot[];
    await this.api.storage.local.set({ groupSnapshots: snapshots.map((s) => ({ ...s, idsValid: false })) });
  }
  async removeGroup(group: chrome.tabGroups.TabGroup, closedAt = Date.now()) {
    // 关闭整个窗口时保留配置，供下次打开浏览器恢复。
    let window: chrome.windows.Window;
    try {
      window = await this.api.windows.get(group.windowId);
    } catch {
      return false;
    }
    if (window.type !== "normal" || window.incognito) return false;
    const session = await this.session();
    const snapshots = ((await this.api.storage.local.get("groupSnapshots")).groupSnapshots || []) as GroupSnapshot[];
    const groups = await this.api.tabGroups.query({});
    // 跨窗口移动也会触发 onRemoved；仍存在的组保留关联。
    if (groups.some((g) => g.id === group.id)) return false;
    // 标签组是运行状态；关闭最后一页或取消分组都不删除持久化的工作区。
    // 即使 VIEW 已先清理绑定，也要移除快照，避免认领以后复用该 ID 的组。
    const modified = session.bindings.some((b) => b.groupId === group.id) ||
      snapshots.some((s) => s.groupId === group.id);
    const snapshot = snapshots.find((s) => s.idsValid && s.groupId === group.id && s.windowId === group.windowId);
    const binding = session.bindings.find((b) => b.groupId === group.id && b.windowId === group.windowId);
    const workspaceId = snapshot?.workspaceId ?? binding?.workspaceId;
    let savedTabs: SavedTab[] | undefined;
    if (workspaceId) {
      const key = `${group.windowId}:${workspaceId}`;
      const remaining = await this.api.tabs.query({});
      const config = await this.config();
      const workspace = config.workspaces.find((w) => w.id === workspaceId);
      const isHiddenWorkspace = Boolean(workspace?.hidden);
      const initiatedBySidebar = session.closedGroups[key]?.groupId === group.id && session.closedGroups[key]?.eligible === false;
      const clearPages = isHiddenWorkspace ? false : (config.settings.clearPagesOnGroupClose !== false);

      if (!initiatedBySidebar && clearPages) {
        // 用户从浏览器关闭非隐藏分组：侧边栏中该工作区的所有待恢复标签全部删除，不残留已关闭标签。
        delete session.closedGroups[key];
        const currentSaved = await this.savedTabs();
        savedTabs = currentSaved.filter((saved) => saved.workspaceId !== workspaceId);
      } else if (snapshot) {
        // 侧栏逐页关闭与浏览器原生整组关闭不是同一个会话恢复路径。
        if (session.closedGroups[key]?.groupId !== group.id || session.closedGroups[key]?.eligible !== false)
          session.closedGroups[key] = { workspaceId: snapshot.workspaceId, windowId: group.windowId,
            groupId: group.id, urls: snapshot.tabs.map((tab) => tab.url), closedAt,
            eligible: snapshot.tabs.length > 0 && !remaining.some((tab) => snapshot.tabs.some((old) => old.id === tab.id)) };
        if (session.closedGroups[key]?.eligible) {
          for (const [otherKey, closed] of Object.entries(session.closedGroups)) {
            if (otherKey !== key && closed.workspaceId === snapshot.workspaceId && closed.eligible)
              delete session.closedGroups[otherKey];
          }
          const pages = snapshot.tabs.map((tab) => ({ ...tab, title: tab.title || tab.url, active: tab.active ?? false }));
          savedTabs = captureNativeArchive(await this.savedTabs(), snapshot.workspaceId, group.windowId, pages, session.opened);
        }
      }
    }
    session.bindings = session.bindings.filter((b) => groups.some((g) => g.id === b.groupId))
      .map((b) => ({ ...b, windowId: groups.find((g) => g.id === b.groupId)!.windowId }));
    await this.api.storage.local.set({
      groupSnapshots: snapshots.filter((s) => s.groupId !== group.id),
      closedGroups: session.closedGroups,
      ...(savedTabs ? { savedTabs } : {}),
    });
    await this.api.storage.session.set({ runtime: session });
    return modified;
  }
  async reconcileGroups(windowId: number) {
    const window = await this.api.windows.get(windowId);
    if (window.type !== "normal" || window.incognito) return false;
    const config = await this.config();
    const session = await this.session();
    const snapshots = ((await this.api.storage.local.get("groupSnapshots")).groupSnapshots || []) as GroupSnapshot[];
    const [allGroups, tabs] = await Promise.all([
      this.api.tabGroups.query({}),
      this.api.tabs.query({ windowId }),
    ]);
    session.bindings = session.bindings.filter((b) => config.workspaces.some((w) => w.id === b.workspaceId) && allGroups.some((g) => g.id === b.groupId))
      .map((b) => ({ ...b, windowId: allGroups.find((g) => g.id === b.groupId)!.windowId }));
    const groups = allGroups.filter((group) => group.windowId === windowId);
    const unbound = groups.filter((group) => !session.bindings.some((binding) => binding.groupId === group.id));
    const urlsFor = (groupId: number) => tabs.filter((tab) => tab.groupId === groupId)
      .map((tab) => tab.pendingUrl || tab.url || "").sort();
    const sameUrls = (left: string[], right: string[]) => left.length > 0 && left.length <= 20 &&
      left.length === right.length && left.every((url, i) => url !== "" && url === right[i]);
    let modified = false;
    for (const group of unbound) {
      const available = config.workspaces.filter((workspace) =>
        !session.bindings.some((binding) => binding.workspaceId === workspace.id && binding.windowId === windowId),
      );
      const exact = snapshots.filter((snapshot) => snapshot.idsValid && snapshot.groupId === group.id &&
        available.some((workspace) => workspace.id === snapshot.workspaceId) &&
        snapshot.tabs?.some((old) => tabs.some((tab) => tab.groupId === group.id && tab.id === old.id && (tab.pendingUrl || tab.url) === old.url)));
      let workspace = exact.length === 1 ? available.find((w) => w.id === exact[0].workspaceId) : undefined;
      if (!workspace) {
        const urls = urlsFor(group.id);
        const matching = [...new Set(snapshots.filter((snapshot) =>
          available.some((w) => w.id === snapshot.workspaceId && !session.bindings.some((b) => b.workspaceId === w.id)) &&
          sameUrls(urls, (snapshot.tabs || []).map((tab) => tab.url).sort()),
        ).map((snapshot) => snapshot.workspaceId))];
        const matchingGroups = unbound.filter((other) => sameUrls(urls, urlsFor(other.id)));
        if (matching.length === 1 && matchingGroups.length === 1)
          workspace = available.find((w) => w.id === matching[0]);
      }
      if (!workspace && group.title?.trim()) {
        const candidates = available.filter((w) => w.name === group.title!.trim() && w.color === group.color &&
          !session.bindings.some((binding) => binding.workspaceId === w.id));
        const matchingGroups = unbound.filter((g) => g.title?.trim() === group.title!.trim() && g.color === group.color);
        if (candidates.length === 1 && matchingGroups.length === 1) workspace = candidates[0];
      }
      if (!workspace) {
        if (config.workspaces.length >= 100) continue;
        workspace = { id: crypto.randomUUID(), name: group.title?.trim().slice(0, 60) || "未命名分组", color: group.color, createdAt: new Date().toISOString() };
        config.workspaces.push(workspace);
      } else {
        workspace.name = group.title?.trim().slice(0, 60) || "未命名分组";
        workspace.color = group.color;
      }
      session.bindings.push({ workspaceId: workspace.id, groupId: group.id, windowId });
      // 分组已确认归属后，按快照恢复固定入口；跨浏览器会话只接受唯一的网址匹配。
      const members = tabs.filter((tab) => tab.groupId === group.id);
      const used = new Set<number>();
      for (const shortcut of config.shortcuts.filter((item) => item.workspaceId === workspace.id)) {
        const candidates = new Set<number>();
        for (const snapshot of snapshots.filter((item) => item.workspaceId === workspace.id)) {
          for (const old of snapshot.tabs.filter((item) => item.shortcutId === shortcut.id && item.shortcutUrl === shortcut.url)) {
            const exact = snapshot.idsValid && snapshot.groupId === group.id && snapshot.windowId === windowId
              ? members.find((tab) => tab.id === old.id) : undefined;
            const matching = exact ? [exact] : members.filter((tab) => (tab.pendingUrl || tab.url) === old.url);
            if (matching.length === 1 && matching[0].id !== undefined) candidates.add(matching[0].id);
          }
        }
        if (candidates.size !== 1) continue;
        const [id] = candidates;
        if (used.has(id)) continue;
        session.opened[`${windowId}:${shortcut.id}`] = id;
        used.add(id);
      }
      if (tabs.some((tab) => tab.active && tab.groupId === group.id)) session.active[windowId] = workspace.id;
      modified = true;
    }
    if (modified) await this.save(config, session);
    return modified;
  }
  // 浏览器事件只作为触发信号，始终读取当前快照，避免旧事件覆盖新编辑。
  async syncGroups(
    windowId: number,
    discoverId?: number,
    syncOrder = false,
    sourceId = discoverId,
  ) {
    let window: chrome.windows.Window;
    try {
      window = await this.api.windows.get(windowId);
    } catch {
      return;
    }
    if (window.type !== "normal" || window.incognito) return;
    const config = await this.config(),
      session = await this.session();
    const [groups, tabs] = await Promise.all([
      this.api.tabGroups.query({}),
      this.api.tabs.query({ windowId }),
    ]);
    session.bindings = session.bindings
      .filter(
        (b) =>
          config.workspaces.some((w) => w.id === b.workspaceId) &&
          groups.some((g) => g.id === b.groupId),
      )
      .map((b) => ({
        ...b,
        windowId: groups.find((g) => g.id === b.groupId)!.windowId,
      }));
    let modified = false;
    const local = groups
      .filter((g) => g.windowId === windowId)
      .sort((a, b) => (a.id === sourceId ? -1 : b.id === sourceId ? 1 : 0));
    const processed = new Set<string>();
    for (const group of local) {
      let binding = session.bindings.find((b) => b.groupId === group.id);
      if (!binding && group.id === discoverId) {
        if (config.workspaces.length >= 100) continue;
        const id = crypto.randomUUID();
        config.workspaces.push({
          id,
          name: group.title?.trim().slice(0, 60) || "未命名分组",
          color: group.color,
          createdAt: new Date().toISOString(),
        });
        binding = { workspaceId: id, windowId, groupId: group.id };
        session.bindings.push(binding);
        modified = true;
      }
      if (!binding) continue;
      if (processed.has(binding.workspaceId)) continue;
      processed.add(binding.workspaceId);
      const workspace = config.workspaces.find(
        (w) => w.id === binding.workspaceId,
      )!;
      const name = group.title?.trim().slice(0, 60) || "未命名分组";
      if (workspace.name !== name || workspace.color !== group.color) {
        if (this.api.bookmarks && workspace.name !== name)
          await new BookmarkSync(this.api).renameFolder(workspace.id, name);
        workspace.name = name;
        workspace.color = group.color;
        modified = true;
        for (const other of groups.filter(
          (g) =>
            g.id !== group.id &&
            session.bindings.some(
              (b) => b.workspaceId === workspace.id && b.groupId === g.id,
            ),
        )) {
          if (other.title !== name || other.color !== group.color)
            await this.api.tabGroups.update(other.id, {
              title: name,
              color: group.color,
            });
        }
      }
    }
    if (syncOrder) {
      const order = local
        .map((g) => ({
          group: g,
          index: Math.min(
            ...tabs.filter((t) => t.groupId === g.id).map((t) => t.index),
          ),
        }))
        .sort((a, b) => a.index - b.index)
        .map(
          ({ group }) =>
            session.bindings.find((b) => b.groupId === group.id)?.workspaceId,
        )
        .filter((id): id is string => Boolean(id));
      const ids = [...new Set(order)],
        present = new Set(ids),
        slots = config.workspaces.filter((w) => present.has(w.id));
      if (slots.some((w, i) => w.id !== ids[i])) {
        const byId = new Map(config.workspaces.map((w) => [w.id, w]));
        let i = 0;
        config.workspaces = config.workspaces.map((w) =>
          present.has(w.id) ? byId.get(ids[i++])! : w,
        );
        modified = true;
      }
    }
    const active = tabs.find((t) => t.active),
      binding =
        active && session.bindings.find((b) => b.groupId === active.groupId);
    if (binding) {
      session.active[windowId] = binding.workspaceId;
      session.recent[`${windowId}:${binding.workspaceId}`] = active!.id!;
    }
    if (modified)
      await this.api.storage.local.set({ config: validateConfig(config) });
    await this.api.storage.session.set({ runtime: session });
    await this.rememberBindings(windowId, config, session, tabs);
    return modified;
  }
  private async rememberBindings(windowId: number, config: Config, session: Session, tabs: chrome.tabs.Tab[]) {
    const previous = ((await this.api.storage.local.get("groupSnapshots")).groupSnapshots || []) as GroupSnapshot[];
    const current = session.bindings.filter((b) => b.windowId === windowId).map((b) => ({
      ...b, idsValid: true,
      tabs: tabs.filter((tab) => tab.groupId === b.groupId && tab.id !== undefined && (tab.pendingUrl || tab.url))
        .map((tab) => {
          const shortcut = config.shortcuts.find((item) => item.workspaceId === b.workspaceId && session.opened[`${windowId}:${item.id}`] === tab.id);
          return { id: tab.id!, url: (tab.pendingUrl || tab.url)!, title: tab.title,
            favicon: tab.favIconUrl, active: tab.active,
            ...(shortcut ? { shortcutId: shortcut.id, shortcutUrl: shortcut.url } : {}) };
        }),
    })).filter((b) => b.tabs.length > 0);
    await this.api.storage.local.set({ groupSnapshots: [
      ...previous.filter((s) => config.workspaces.some((w) => w.id === s.workspaceId) &&
        !current.some((b) => b.workspaceId === s.workspaceId && b.windowId === s.windowId)),
      ...current,
    ] });
  }
  async orderGroups(windowId: number, config: Config, session: Session) {
    const ids = config.workspaces.flatMap((w) =>
      session.bindings
        .filter((b) => b.workspaceId === w.id && b.windowId === windowId)
        .map((b) => b.groupId),
    );
    for (let i = 0; i < ids.length; i++) {
      const tabs = await this.api.tabs.query({ windowId });
      const current = [
        ...new Set(
          tabs
            .filter((t) => ids.includes(t.groupId))
            .sort((a, b) => a.index - b.index)
            .map((t) => t.groupId),
        ),
      ];
      if (current[i] === ids[i] || !current.includes(ids[i])) continue;
      const index = Math.min(
        ...tabs.filter((t) => t.groupId === current[i]).map((t) => t.index),
      );
      if (Number.isFinite(index))
        await this.api.tabGroups.move(ids[i], { index });
    }
  }
  async config(): Promise<Config> {
    const saved = (await this.api.storage.local.get("config")).config;
    if (saved) return validateConfig(saved);
    const lang = resolveLanguage();
    const config: Config = {
      version: 1,
      workspaces: [
        {
          id: crypto.randomUUID(),
          name: lang === "zh" ? "工作区" : "Workspace",
          color: "blue",
          createdAt: new Date().toISOString(),
        },
      ],
      shortcuts: [],
      apps: [],
      settings: { autoGroup: false },
    };
    await this.api.storage.local.set({ config });
    return config;
  }
  async session(): Promise<Session> {
    const [runtime, local] = await Promise.all([
      this.api.storage.session.get("runtime"),
      this.api.storage.local.get("closedGroups"),
    ]);
    const saved = (runtime.runtime as Partial<Session>) || {};
    return {
      ...initialSession(),
      ...saved,
      // 关闭凭据跨扩展重载保留；旧版 session 数据仍可在下次写入时迁入 local。
      closedGroups: (local.closedGroups as Session["closedGroups"] | undefined) ?? saved.closedGroups ?? {},
    };
  }
  private async saveClosedGroups(session: Session) {
    await this.api.storage.local.set({ closedGroups: session.closedGroups });
    await this.api.storage.session.set({ runtime: session });
  }
  private clearClosedGroups(session: Session, workspaceId: string) {
    for (const [key, closed] of Object.entries(session.closedGroups))
      if (closed.workspaceId === workspaceId) delete session.closedGroups[key];
  }
  async save(config: Config, session: Session) {
    await this.api.storage.local.set({ config: validateConfig(config) });
    await this.api.storage.session.set({ runtime: session });
  }
  async savedTabs(): Promise<SavedTab[]> {
    return ((await this.api.storage.local.get("savedTabs")).savedTabs || []) as SavedTab[];
  }
  private checkRestoreUrl(url: string) {
    if (!["http:", "https:", "file:", "chrome:", "about:"].includes(new URL(url).protocol))
      throw new Error("分组包含无法恢复的页面，请先移出该页面再关闭分组");
  }
  async closeWorkspace(windowId: number, workspaceId: string, view: View, clearPages = false) {
    const tabs = view.tabs.filter((tab) => tab.workspaceId === workspaceId);
    if (!tabs.length) return view;
    for (const tab of tabs) this.checkRestoreUrl(tab.url);
    const previous = await this.savedTabs();
    const session = await this.session();
    session.closedGroups[`${windowId}:${workspaceId}`] = { workspaceId, windowId, groupId: tabs[0].groupId,
      urls: tabs.map((tab) => tab.url), closedAt: Date.now(), eligible: false };
    // 部分恢复后再次关闭时，已在保存记录中的标签不重复追加。
    const fresh = tabs.filter((tab) => !previous.some((saved) =>
      saved.workspaceId === workspaceId && session.opened[`${windowId}:saved:${saved.id}`] === tab.id));
    const captured = fresh.map((tab) => ({
      id: crypto.randomUUID(), workspaceId, title: tab.title, url: tab.url, restoreAsNewGroup: true,
      favicon: tab.favicon, active: tab.active,
      ...(tab.shortcutId ? { shortcutId: tab.shortcutId, shortcutUrl: view.config.shortcuts.find((item) => item.id === tab.shortcutId)?.url } : {}),
    }));
    // 先完成持久化再关标签，存储失败时绝不关闭页面。
    let savedTabs = [...previous, ...captured];
    await this.api.storage.local.set({ savedTabs, closedGroups: session.closedGroups });
    await this.api.storage.session.set({ runtime: session });
    // 批量移除遇到无效 ID 会中断，独立请求保证其他页面仍有机会关闭。
    const current = new Map((await this.api.tabs.query({ windowId })).map((tab) => [tab.id, tab.groupId]));
    const targets = tabs.filter((tab) => current.get(tab.id) === tab.groupId);
    const results = await Promise.allSettled(targets.map((tab) => this.api.tabs.remove(tab.id)));
    const remaining = await this.api.tabs.query({});
    const openIds = new Set(remaining.map((tab) => tab.id));
    // 仍在浏览器中的页面（包括操作期间移出的页面）无需恢复。
    if (fresh.some((tab) => openIds.has(tab.id))) {
      savedTabs = [...previous, ...captured.filter((_tab, i) => !openIds.has(fresh[i].id))];
      await this.api.storage.local.set({ savedTabs });
    }
    if (clearPages) {
      // 固定入口及其关联记录保留；普通页面的历史记录从侧边栏清除。
      savedTabs = savedTabs.filter((saved) => saved.workspaceId !== workspaceId ||
        view.config.shortcuts.some((shortcut) => shortcut.workspaceId === workspaceId &&
          shortcut.id === saved.shortcutId && shortcut.url === saved.shortcutUrl));
      await this.api.storage.local.set({ savedTabs });
    }
    const groupIds = new Set(tabs.map((tab) => tab.groupId));
    const windowTabs = remaining.filter((tab) => tab.windowId === windowId);
    if (windowTabs.some((tab) => groupIds.has(tab.groupId))) {
      const failure = results.find((result) => result.status === "rejected");
      throw failure?.reason ?? new Error("分组仍有标签页打开，请重试");
    }
    // 窗口内的最后一组关闭时，窗口本身也可能关闭。
    return windowTabs.length ? this.view(windowId) : { ...view, tabs: [], savedTabs };
  }
  private async tryRestoreGroup(windowId: number, workspaceId: string) {
    const groups = await this.api.tabGroups.query({ windowId });
    const session = await this.session();
    const key = `${windowId}:${workspaceId}`;
    if (session.bindings.some((b) => b.workspaceId === workspaceId && b.windowId === windowId && groups.some((g) => g.id === b.groupId))) return false;
    const workspace = (await this.config()).workspaces.find((w) => w.id === workspaceId);
    // 浏览器重启后窗口 ID 可能改变，只把旧记录作为会话匹配线索，不沿用旧 ID。
    const local = session.closedGroups[key];
    const closed = local?.eligible ? local : Object.values(session.closedGroups)
      .filter((record) => record.workspaceId === workspaceId && record.eligible).sort((a, b) => b.closedAt - a.closedAt)[0];
    const restored = workspace && closed && await restoreNativeGroup(this.api, { ...closed, windowId }, workspace);
    if (!restored) return;
    session.bindings.push({ workspaceId, windowId: restored.windowId, groupId: restored.id });
    this.clearClosedGroups(session, workspaceId);
    await this.saveClosedGroups(session);
    return true;
  }
  async resumeWorkspace(windowId: number, workspaceId: string, savedTabId?: string, skipNativeRestore = false) {
    const saved = (await this.savedTabs()).filter((tab) => tab.workspaceId === workspaceId);
    const requested = savedTabId ? saved.filter((tab) => tab.id === savedTabId) : saved;
    if (!requested.length) return;
    for (const tab of requested) this.checkRestoreUrl(tab.url);
    if (!skipNativeRestore) await this.reconcileGroups(windowId);
    // 优先复用或恢复原组；没有可用原组时，按归档自动重建。
    const restored = !skipNativeRestore && requested.some((tab) => !tab.restoreAsNewGroup) &&
      await this.tryRestoreGroup(windowId, workspaceId);
    // 原生恢复会打开完整原组；按网址重建时只处理被点击的归档。
    const selected = savedTabId && restored ? saved.filter((tab) => !tab.restoreAsNewGroup) : requested;
    await this.restoreSavedTabs(windowId, workspaceId, saved, selected, savedTabId);
  }
  private async restoreSavedTabs(windowId: number, workspaceId: string, saved: SavedTab[], selected: SavedTab[], savedTabId?: string) {
    if (!selected.length) return;
    const view = await this.view(windowId);
    const owned = view.tabs.filter((tab) => tab.workspaceId === workspaceId);
    // 手动或部分原生恢复后，已打开的原归档不再作为待打开页面保留。
    const confirmedOpen = new Set<string>();
    const unmatched = [...owned];
    for (const tab of [...selected, ...saved.filter((item) => !selected.includes(item))]) {
      if (tab.restoreAsNewGroup) continue;
      const index = unmatched.findIndex((item) => item.url === tab.url);
      if (index >= 0) {
        confirmedOpen.add(tab.id);
        unmatched.splice(index, 1);
      }
    }
    const used = new Set<number>();
    let focusId: number | undefined;
    for (const tab of selected) {
      const session = await this.session();
      const key = `${windowId}:saved:${tab.id}`;
      const current = await this.api.tabs.query({ windowId });
      // 保存恢复进度；中途失败后重试时复用已经创建的标签，包括相同网址的多个实例。
      const progress = current.find((item) => item.id === session.opened[key] && (item.pendingUrl || item.url) === tab.url &&
        (item.groupId === -1 || session.bindings.some((b) => b.workspaceId === workspaceId && b.groupId === item.groupId)));
      // 重建后剩余归档代表尚未打开的独立实例，不能仅因网址相同就复用已打开的另一页。
      const existing = progress || (!tab.restoreAsNewGroup ? owned.find((item) => !used.has(item.id) && item.url === tab.url) : undefined);
      if (!existing) this.checkRestoreUrl(tab.url);
      const id = existing?.id ?? (await this.api.tabs.create({ windowId, url: tab.url, active: false })).id;
      if (id === undefined) throw new Error("标签创建失败，已保存的分组仍然保留，请重试");
      session.opened[key] = id;
      await this.api.storage.session.set({ runtime: session });
      await this.add(windowId, workspaceId, id);
      const shortcut = view.config.shortcuts.find((item) => item.id === tab.shortcutId && item.url === tab.shortcutUrl && item.workspaceId === workspaceId);
      if (shortcut) {
        const next = await this.session();
        next.opened[`${windowId}:${shortcut.id}`] = id;
        await this.api.storage.session.set({ runtime: next });
      }
      used.add(id);
      if (tab.id === savedTabId || (!savedTabId && (focusId === undefined || tab.active))) focusId = id;
      // 每打开一页就持久化进度，其余归档继续保留；重载后不会把已打开的重复网址再算一次。
      const next = await this.session();
      delete next.opened[key];
      this.clearClosedGroups(next, workspaceId);
      await this.api.storage.local.set({
        savedTabs: (await this.savedTabs()).filter((item) => item.id !== tab.id && !confirmedOpen.has(item.id))
          .map((item) => item.workspaceId === workspaceId ? { ...item, restoreAsNewGroup: true } : item),
        closedGroups: next.closedGroups,
      });
      await this.api.storage.session.set({ runtime: next });
    }
    await this.activate(windowId, workspaceId);
    if (focusId !== undefined) await this.api.tabs.update(focusId, { active: true });
  }
  async view(windowId: number): Promise<View> {
    const window = await this.api.windows.get(windowId);
    if (window.type !== "normal" || window.incognito)
      throw new Error("请使用普通浏览器窗口");
    const config = await this.config(),
      session = await this.session();
    const [tabs, groups] = await Promise.all([
      this.api.tabs.query({ windowId }),
      this.api.tabGroups.query({}),
    ]);
    const { activeId, tabs: mappedTabs, unboundGroups, bindings, opened } =
      projectWorkspaceView(windowId, config, session, tabs, groups);
    session.bindings = bindings;
    session.opened = opened;
    session.active[windowId] = activeId;
    await this.api.storage.session.set({ runtime: session });
    await this.rememberBindings(windowId, config, session, tabs);
    const iconSources = ((await this.api.storage.local.get("iconSources")).iconSources || {}) as View["iconSources"];
    let iconsChanged = false;
    for (const tab of mappedTabs) {
      if (!tab.favicon || tab.favicon.length > 8192 || !/^(https?:\/\/|data:image\/)/i.test(tab.favicon)) continue;
      const keys = tab.shortcutId ? [`page:${tab.shortcutId}`] : [];
      if (tab.appId) keys.push(`app:${tab.appId}`);
      for (const key of keys) {
        if (iconSources[key]?.iconUrl === tab.favicon && iconSources[key]?.pageUrl === tab.url) continue;
        const previous = iconSources[key];
        let image: string | undefined;
        try {
          if (previous && new URL(previous.pageUrl).origin === new URL(tab.url).origin) image = previous.image;
        } catch { /* Invalid old addresses cannot supply an icon. */ }
        iconSources[key] = { pageUrl: tab.url, iconUrl: tab.favicon, ...(image ? { image } : {}) };
        iconsChanged = true;
      }
    }
    if (iconsChanged) await this.api.storage.local.set({ iconSources });
    return {
      config,
      activeId,
      windowId,
      tabs: mappedTabs,
      savedTabs: (await this.savedTabs()).filter((tab) => config.workspaces.some((w) => w.id === tab.workspaceId) &&
        !mappedTabs.some((opened) => opened.workspaceId === tab.workspaceId && opened.url === tab.url &&
          opened.id === session.opened[`${windowId}:saved:${tab.id}`])),
      iconSources,
      unboundGroups,
    };
  }
  async active(windowId: number) {
    return (await this.view(windowId)).activeId;
  }
  async cacheLocalAppIcon(tabId: number) {
    const tab = await this.api.tabs.get(tabId);
    const session = await this.session();
    const appKey = Object.entries(session.opened).find(([key, id]) => key.startsWith(`${tab.windowId}:app:`) && id === tabId)?.[0];
    if (!appKey || !tab.url || !tab.favIconUrl) return false;
    let page: URL, icon: URL;
    try {
      page = new URL(tab.url);
      icon = new URL(tab.favIconUrl);
    } catch { return false; }
    if (page.origin !== icon.origin || !["http:", "https:"].includes(icon.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(icon.hostname) || icon.username || icon.password) return false;
    const response = await fetch(icon.href, { cache: "no-cache", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(3000) });
    if (!response.ok) return false;
    const blob = await response.blob();
    const mime = blob.type.split(";")[0].toLowerCase();
    if (!blob.size || blob.size > 131072 || !/^image\/(png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml)$/.test(mime)) return false;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    const image = `data:${mime};base64,${btoa(binary)}`;
    const current = await this.api.tabs.get(tabId);
    if (current.url !== tab.url || current.favIconUrl !== tab.favIconUrl) return false;
    const sources = ((await this.api.storage.local.get("iconSources")).iconSources || {}) as View["iconSources"];
    const key = `app:${appKey.slice(`${tab.windowId}:app:`.length)}`;
    if (sources[key]?.image === image && sources[key]?.pageUrl === tab.url && sources[key]?.iconUrl === tab.favIconUrl) return false;
    sources[key] = { pageUrl: tab.url, iconUrl: tab.favIconUrl, image };
    await this.api.storage.local.set({ iconSources: sources });
    return true;
  }
  async add(windowId: number, workspaceId: string, tabId: number, expectedGroupId?: number) {
    const config = await this.config(),
      session = await this.session();
    const workspace = config.workspaces.find((w) => w.id === workspaceId);
    if (!workspace) throw new Error("工作区不存在");
    const tab = await this.api.tabs.get(tabId);
    if (expectedGroupId !== undefined && tab.groupId !== expectedGroupId)
      throw new Error("标签分组已发生变化，请刷新后重试");
    if (
      tab.windowId !== windowId ||
      tab.pinned ||
      tab.url?.startsWith("chrome-extension:")
    )
      throw new Error("请先取消固定，或选择当前窗口的普通标签");
    const groups = await this.api.tabGroups.query({ windowId });
    const binding = session.bindings.find(
      (b) =>
        b.workspaceId === workspaceId &&
        b.windowId === windowId &&
        groups.some((g) => g.id === b.groupId),
    );
    const groupId = await this.api.tabs.group(
      binding
        ? { groupId: binding.groupId, tabIds: tabId }
        : { tabIds: tabId, createProperties: { windowId } },
    );
    if (!binding) session.bindings.push({ workspaceId, windowId, groupId });
    await this.api.tabGroups.update(groupId, {
      title: workspace.name,
      color: workspace.color,
    });
    await this.api.storage.session.set({ runtime: session });
    if (!binding) await this.orderGroups(windowId, config, session);
  }
  async activate(windowId: number, id: string): Promise<number> {
    const view = await this.view(windowId);
    if (!view.config.workspaces.some((w) => w.id === id))
      throw new Error("工作区不存在");
    const current = await this.session();
    current.active[windowId] = id;
    await this.api.storage.session.set({ runtime: current });
    const config = await this.config();
    const ws = config.workspaces.find((w) => w.id === id);
    if (ws?.hidden) {
      delete ws.hidden;
      await this.save(config, current);
    }
    const target = current.bindings.find(
      (b) => b.windowId === windowId && b.workspaceId === id,
    );
    if (target) {
      await this.api.tabGroups.update(target.groupId, { collapsed: false });
      const tabs = view.tabs.filter((t) => t.workspaceId === id);
      const recent =
        tabs.find((t) => t.id === current.recent[`${windowId}:${id}`]) ||
        tabs[0];
      if (recent) await this.api.tabs.update(recent.id, { active: true });
      for (const binding of current.bindings.filter(
        (b) => b.windowId === windowId && b.workspaceId !== id,
      ))
        await this.api.tabGroups.update(binding.groupId, { collapsed: true });
    }
    return windowId;
  }
  async isAppTab(windowId: number, tabId: number) {
    const session = await this.session();
    return Object.entries(session.opened).some(([key, id]) => key.startsWith(`${windowId}:app:`) && id === tabId);
  }
  async closeApp(appId: string) {
    const session = await this.session();
    const keys = Object.keys(session.opened).filter((key) => {
      const [windowId, kind, id] = key.split(":");
      return /^\d+$/.test(windowId) && kind === "app" && id === appId;
    });
    if (!keys.length) return;
    const ids = [...new Set(keys.map((key) => session.opened[key]))];
    const tabs = await this.api.tabs.query({});
    const existing = ids.filter((id) => tabs.some((tab) => tab.id === id));
    if (existing.length) await this.api.tabs.remove(existing);
    for (const key of keys) delete session.opened[key];
    await this.api.storage.session.set({ runtime: session });
  }
  async unlinkApp(appId: string) {
    const config = await this.config();
    config.apps = config.apps.filter((link) => link.appId !== appId);
    await this.save(config, await this.session());
    await this.closeApp(appId);
  }
  async openApp(windowId: number, appId: string, url: string, workspaceId?: string) {
    const target = validUrl(url);
    const session = await this.session();
    const key = `${windowId}:app:${appId}`;
    const view = await this.view(windowId);
    let existing = view.tabs.find((tab) => tab.id === session.opened[key]);
    if (!existing) {
      // 浏览器重启后会话键丢失，复用同一窗口中的独立页面或工作区页面。
      const matches = view.tabs.filter((tab) => (tab.groupId === -1 || tab.workspaceId) && !tab.pinned &&
        tab.url === target && (!tab.appId || tab.appId === appId));
      if (matches.length === 1) existing = matches[0];
    }
    const tabId = existing?.id ?? (await this.api.tabs.create({ windowId, url: target, active: false })).id;
    if (tabId === undefined) throw new Error("标签创建失败");
    const current = await this.session();
    current.opened[key] = tabId;
    await this.api.storage.session.set({ runtime: current });
    if (workspaceId) {
      if (existing?.workspaceId !== workspaceId) await this.add(windowId, workspaceId, tabId);
      await this.activate(windowId, workspaceId);
    }
    const navigate = existing && existing.url !== target &&
      (!workspaceId || new URL(existing.url).origin !== new URL(target).origin);
    await this.api.tabs.update(tabId, navigate ? { url: target, active: true } : { active: true });
  }
  async open(windowId: number, workspaceId: string, url: string, key: string, skipNativeRestore = false) {
    validUrl(url);
    if (!skipNativeRestore) await this.reconcileGroups(windowId);
    const restored = !skipNativeRestore && await this.tryRestoreGroup(windowId, workspaceId);
    if (restored) {
      const saved = (await this.savedTabs()).filter((tab) => tab.workspaceId === workspaceId && !tab.restoreAsNewGroup);
      await this.restoreSavedTabs(windowId, workspaceId, saved, saved);
    }
    const view = await this.view(windowId),
      session = await this.session();
    const existing =
      view.tabs.find(
        (t) =>
          t.id === session.opened[`${windowId}:${key}`] &&
          t.workspaceId === workspaceId &&
          (!t.shortcutId || t.shortcutId === key),
      ) ||
      view.tabs.find((t) => t.workspaceId === workspaceId && t.url === url && (!t.shortcutId || t.shortcutId === key));
    // 点击闲置固定入口也可唤醒整组；本次只恢复关闭前已打开的页面。
    if (restored && !existing) {
      await this.activate(windowId, workspaceId);
      return;
    }
    const tabId =
      existing?.id ??
      (await this.api.tabs.create({ windowId, url, active: false })).id;
    if (tabId === undefined) throw new Error("标签创建失败");
    await this.add(windowId, workspaceId, tabId);
    const next = await this.session();
    next.opened[`${windowId}:${key}`] = tabId;
    this.clearClosedGroups(next, workspaceId);
    await this.saveClosedGroups(next);
    await this.activate(windowId, workspaceId);
    await this.api.tabs.update(tabId, { active: true });
  }
  async execute(
    action: Exclude<Action, { type: "NATIVE" }>,
    windowId: number,
  ): Promise<View> {
    if (action.type === "VIEW") {
      await this.reconcileGroups(windowId);
      if (this.api.bookmarks) {
        await this.reconcileBookmarks();
        await new BookmarkSync(this.api).migrate(await this.config());
      }
    }
    const originWindowId = windowId;
    const view = await this.view(windowId),
      config = view.config;
    let session = await this.session();
    const requireWorkspace = (id: string) => {
      const w = config.workspaces.find((w) => w.id === id);
      if (!w) throw new Error("工作区不存在");
      return w;
    };
    const requireTab = (id: number) => {
      const t = view.tabs.find((t) => t.id === id);
      if (!t) throw new Error("标签已关闭或已移到其他窗口");
      return t;
    };
    switch (action.type) {
      case "VIEW":
        return view;
      case "BOOKMARK_FOLDER_RESTORE": {
        const workspace = requireWorkspace(action.workspaceId);
        await new BookmarkSync(this.api).restoreFolder(workspace, config);
        break;
      }
      case "BOOKMARK_WORKSPACES_RESTORE": {
        await new BookmarkSync(this.api).restoreWorkspaces(config, action.ids);
        break;
      }
      case "BOOKMARK_IMPORT": {
        const workspace = requireWorkspace(action.workspaceId);
        await new BookmarkSync(this.api).importBookmarks(workspace, action.ids, config);
        await this.save(config, session);
        break;
      }
      case "WORKSPACE_SAVE": {
        const name = action.name.trim();
        if (!name || name.length > 60) throw new Error("名称应为 1–60 个字符");
        if (action.id) {
          const current = requireWorkspace(action.id);
          const renamed = this.api.bookmarks && current.name !== name
            ? await new BookmarkSync(this.api).renameFolder(current.id, name) : undefined;
          try {
            Object.assign(current, { name, color: action.color });
            for (const b of session.bindings.filter((b) => b.workspaceId === action.id))
              await this.api.tabGroups.update(b.groupId, { title: name, color: action.color });
            await this.save(config, session);
          } catch (error) {
            if (renamed) await this.api.bookmarks.update(renamed.id, { title: renamed.previous }).catch(() => undefined);
            throw error;
          }
        } else {
          const id = crypto.randomUUID();
          config.workspaces.push({
            id,
            name,
            color: action.color,
            createdAt: new Date().toISOString(),
          });
          session.active[windowId] = id;
          await this.save(config, session);
        }
        if (!action.id) {
          const tab = await this.api.tabs.create({
            windowId,
            url: "about:blank",
            active: false,
          });
          if (tab.id === undefined) throw new Error("标签创建失败");
          await this.add(windowId, session.active[windowId], tab.id);
          await this.activate(windowId, session.active[windowId]);
        }
        break;
      }
      case "WORKSPACE_CLOSE":
        requireWorkspace(action.id);
        return this.closeWorkspace(windowId, action.id, view, config.settings.clearPagesOnGroupClose !== false);
      case "WORKSPACE_HIDE": {
        requireWorkspace(action.id);
        const visible = config.workspaces.filter((w) => !w.hidden);
        if (visible.length <= 1 && !visible.every((w) => w.id !== action.id)) {
          throw new Error("至少保留一个可见工作区");
        }
        const wasActive = view.activeId === action.id;
        const target = requireWorkspace(action.id);
        target.hidden = true;
        const tabs = view.tabs.filter((t) => t.workspaceId === action.id);
        if (tabs.length) {
          await this.closeWorkspace(windowId, action.id, view);
        }
        // closeWorkspace 会写入 closedGroups 和恢复快照；重新读取会话，避免旧快照覆盖它。
        const current = await this.session();
        const nextVisible = config.workspaces.find((w) => !w.hidden && w.id !== action.id);
        if (wasActive && nextVisible) {
          current.active[windowId] = nextVisible.id;
          await this.save(config, current);
          await this.activate(windowId, nextVisible.id);
        } else {
          await this.save(config, current);
        }
        break;
      }
      case "WORKSPACE_UNHIDE": {
        const target = requireWorkspace(action.id);
        delete target.hidden;
        await this.save(config, session);
        if (action.restoreAndActivate) {
          await this.reconcileGroups(windowId);
          await this.activate(windowId, action.id);
        }
        break;
      }
      case "WORKSPACE_RECREATE": {
        requireWorkspace(action.id);
        await this.reconcileGroups(windowId);
        const current = await this.view(windowId);
        const saved = (await this.savedTabs()).some((tab) => tab.workspaceId === action.id);
        if (saved) await this.resumeWorkspace(windowId, action.id, undefined, true);
        else if (!current.tabs.some((tab) => tab.workspaceId === action.id)) {
          for (const shortcut of config.shortcuts.filter((item) => item.workspaceId === action.id))
            await this.open(windowId, action.id, shortcut.url, shortcut.id, true);
        }
        await this.activate(windowId, action.id);
        break;
      }
      case "WORKSPACE_RESUME":
        requireWorkspace(action.id);
        await this.resumeWorkspace(windowId, action.id, action.savedTabId);
        break;
      case "WORKSPACE_REMOVE": {
        requireWorkspace(action.id);
        if (config.workspaces.length === 1)
          throw new Error("至少保留一个工作区");
        // 删除配置影响所有窗口，因此显式关闭选项也对这些绑定生效。
        const allTabs = await this.api.tabs.query({});
        const ownedGroups = session.bindings
          .filter((b) => b.workspaceId === action.id)
          .map((b) => b.groupId);
        const ids = allTabs
          .filter((t) => ownedGroups.includes(t.groupId))
          .map((t) => t.id!);
        if (ids.length) {
          if (action.closeTabs) await this.api.tabs.remove(ids);
          else await this.api.tabs.ungroup(ids as [number, ...number[]]);
        }
        config.workspaces = config.workspaces.filter((w) => w.id !== action.id);
        if (!config.workspaces.some((w) => !w.hidden) && config.workspaces.length) {
          delete config.workspaces[0].hidden;
        }
        const removedShortcutIds = config.shortcuts
          .filter((s) => s.workspaceId === action.id)
          .map((s) => s.id);
        if (this.api.bookmarks) {
          await new BookmarkSync(this.api).removeWorkspace(
            action.id,
            Boolean(action.deleteBookmarks),
            removedShortcutIds,
          );
        }
        config.shortcuts = config.shortcuts.filter(
          (s) => s.workspaceId !== action.id,
        );
        config.apps = config.apps.filter((a) => a.workspaceId !== action.id);
        session.bindings = session.bindings.filter(
          (b) => b.workspaceId !== action.id,
        );
        const fallback = config.workspaces.find((w) => !w.hidden) ?? config.workspaces[0];
        for (const key of Object.keys(session.active))
          if (session.active[key] === action.id)
            session.active[key] = fallback.id;
        await this.save(config, session);
        await this.api.storage.local.set({ savedTabs: (await this.savedTabs()).filter((tab) => tab.workspaceId !== action.id) });
        this.clearClosedGroups(session, action.id);
        await this.saveClosedGroups(session);
        break;
      }
      case "WORKSPACE_ACTIVATE":
        windowId = await this.activate(windowId, action.id);
        break;
      case "WORKSPACE_REORDER":
        if (
          action.ids.length !== config.workspaces.length ||
          new Set(action.ids).size !== config.workspaces.length ||
          action.ids.some((id) => !config.workspaces.some((w) => w.id === id))
        )
          throw new Error("工作区顺序无效");
        else {
          config.workspaces = action.ids.map(requireWorkspace);
          await this.save(config, session);
          await this.orderGroups(windowId, config, session);
        }
        break;
      case "TAB_CREATE_BLANK": {
        requireWorkspace(action.workspaceId);
        const tab = await this.api.tabs.create({ windowId, url: "about:blank", active: false });
        if (tab.id === undefined) throw new Error("标签创建失败");
        await this.add(windowId, action.workspaceId, tab.id, -1);
        await this.activate(windowId, action.workspaceId);
        await this.api.tabs.update(tab.id, { active: true });
        break;
      }
      case "TAB_ADD": {
        requireWorkspace(action.workspaceId);
        const tabId = action.tabId ?? view.tabs.find((t) => t.active)?.id;
        if (tabId === undefined) throw new Error("没有选中的标签");
        const tab = requireTab(tabId);
        if (tab.groupId !== -1 || tab.appId)
          throw new Error("该标签已属于分组或本地应用，请使用移动操作");
        const current = await this.api.tabs.get(tabId);
        if (current.windowId !== windowId || current.groupId !== -1)
          throw new Error("标签分组已发生变化，请刷新后重试");
        await this.add(windowId, action.workspaceId, tabId, -1);
        // 批量加入时仅最后一个（或显式 activate）才切换激活标签与工作区。
        if (action.activate !== false) {
          await this.activate(windowId, action.workspaceId);
          await this.api.tabs.update(tabId, { active: true });
        }
        break;
      }
      case "TAB_MOVE_WORKSPACE": {
        requireWorkspace(action.workspaceId);
        requireWorkspace(action.sourceWorkspaceId);
        const tab = requireTab(action.tabId);
        if (tab.workspaceId !== action.sourceWorkspaceId || tab.groupId === -1)
          throw new Error("标签归属已发生变化，请刷新后重试");
        const current = await this.api.tabs.get(action.tabId);
        if (current.windowId !== windowId || current.groupId !== tab.groupId)
          throw new Error("标签分组已发生变化，请刷新后重试");
        if (action.workspaceId === action.sourceWorkspaceId) break;
        await this.add(windowId, action.workspaceId, action.tabId, tab.groupId);
        break;
      }
      case "TAB_FOCUS": {
        requireTab(action.tabId);
        await this.api.tabs.update(action.tabId, { active: true });
        break;
      }
      case "SAVED_TAB_REMOVE": {
        requireWorkspace(action.workspaceId);
        const saved = await this.savedTabs();
        const target = saved.find((tab) => tab.id === action.id);
        if (!target) break;
        if (target.workspaceId !== action.workspaceId)
          throw new Error("保存的标签不属于此工作区，请刷新后重试");
        await this.api.storage.local.set({ savedTabs: saved.filter((tab) => tab.id !== action.id) });
        for (const key of Object.keys(session.opened))
          if (key.endsWith(`:saved:${action.id}`)) delete session.opened[key];
        // 列表已被编辑，原生整组恢复会把移除的页面带回来，作废这次整组恢复凭据。
        this.clearClosedGroups(session, action.workspaceId);
        await this.saveClosedGroups(session);
        break;
      }
      case "TAB_REMOVE": {
        const tab = requireTab(action.tabId);
        if (action.close) {
          // 最后一页关闭会移除 Chrome 分组，但单页关闭不应被当作整组归档。
          const lastInGroup = tab.workspaceId && tab.groupId !== -1 &&
            !view.tabs.some((other) => other.groupId === tab.groupId && other.id !== tab.id);
          const key = `${windowId}:${tab.workspaceId}`;
          const previousClosed = session.closedGroups[key];
          if (lastInGroup) {
            session.closedGroups[key] = {
              workspaceId: tab.workspaceId!, windowId, groupId: tab.groupId,
              urls: [], closedAt: Date.now(), eligible: false,
            };
            await this.saveClosedGroups(session);
          }
          try {
            await this.api.tabs.remove(action.tabId);
          } catch (error) {
            if (lastInGroup) {
              if (previousClosed) session.closedGroups[key] = previousClosed;
              else delete session.closedGroups[key];
              await this.saveClosedGroups(session);
            }
            throw error;
          }
        } else await this.api.tabs.ungroup(action.tabId);
        break;
      }
      case "TAB_MOVE":
        requireTab(action.tabId);
        await this.api.tabs.move(action.tabId, { index: action.index });
        break;
      case "GROUP_ADOPT": {
        requireWorkspace(action.workspaceId);
        const group = await this.api.tabGroups.get(action.groupId);
        if (!group || group.windowId !== windowId)
          throw new Error("分组已不存在或不在当前窗口");
        if (session.bindings.some((b) => b.groupId === action.groupId))
          throw new Error("该分组已关联工作区，请刷新后重试");
        if (session.bindings.some((b) => b.windowId === windowId && b.workspaceId === action.workspaceId))
          throw new Error("该工作区已有分组，无法恢复关联");
        session.bindings.push({
          workspaceId: action.workspaceId,
          windowId,
          groupId: action.groupId,
        });
        await this.save(config, session);
        await this.api.tabGroups.update(action.groupId, {
          title: requireWorkspace(action.workspaceId).name,
          color: requireWorkspace(action.workspaceId).color,
        });
        break;
      }
      case "GROUP_IMPORT": {
        const group = await this.api.tabGroups.get(action.groupId);
        if (!group || group.windowId !== windowId)
          throw new Error("分组已不存在或不在当前窗口");
        if (session.bindings.some((b) => b.groupId === group.id))
          throw new Error("该分组已关联工作区，请刷新后重试");
        if (config.workspaces.length >= 100) throw new Error("工作区数量已达上限");
        const id = crypto.randomUUID();
        config.workspaces.push({
          id,
          name: group.title?.trim().slice(0, 60) || "未命名分组",
          color: group.color,
          createdAt: new Date().toISOString(),
        });
        session.bindings.push({ workspaceId: id, windowId, groupId: group.id });
        if (view.tabs.some((tab) => tab.active && tab.groupId === group.id))
          session.active[windowId] = id;
        await this.save(config, session);
        break;
      }
      case "SHORTCUT_SAVE": {
        requireWorkspace(action.workspaceId);
        const url = validUrl(action.url),
          name = action.name.trim() || new URL(url).hostname;
        if (name.length > 200) throw new Error("名称过长");
        const existing =
          action.id ? config.shortcuts.find((s) => s.id === action.id) : undefined;
        if (action.id && !existing) throw new Error("页面不存在");
        if (config.shortcuts.some((s) => s.workspaceId === action.workspaceId && s.url === url && s.id !== action.id))
          throw new Error("该网址已在当前工作区收藏");
        const tab = action.tabId === undefined ? undefined : requireTab(action.tabId);
        if (tab && (tab.url !== url || (tab.workspaceId === action.workspaceId && tab.shortcutId && tab.shortcutId !== existing?.id)))
          throw new Error("标签页面或所属工作区已发生变化，请刷新后重试");
        // 收藏来自其他工作区或未分组的标签时，先把它移动到目标工作区。
        if (tab && tab.workspaceId !== action.workspaceId) {
          if (tab.pinned || tab.appId)
            throw new Error("请先取消固定，或选择当前窗口的普通标签");
          const current = await this.api.tabs.get(tab.id);
          if (current.windowId !== windowId || current.groupId !== tab.groupId)
            throw new Error("标签分组已发生变化，请刷新后重试");
          await this.add(windowId, action.workspaceId, tab.id, tab.groupId);
          // add() 内部另取 session 写入分组绑定；同步回本地引用，避免末尾 save 覆盖，
          // 并在新 session 上清除该标签旧的固定关联。
          session = await this.session();
          for (const key of Object.keys(session.opened)) {
            if (session.opened[key] !== tab.id) continue;
            const id = key.slice(key.indexOf(":") + 1);
            const linked = config.shortcuts.find((item) => item.id === id);
            if (!linked || linked.id !== existing?.id) delete session.opened[key];
          }
        }
        if (existing && existing.url !== url) {
          for (const key of Object.keys(session.opened))
            if (key.slice(key.indexOf(":") + 1) === existing.id) delete session.opened[key];
        }
        const shortcut = existing ?? { id: crypto.randomUUID(), workspaceId: action.workspaceId, name, url };
        if (this.api.bookmarks) await new BookmarkSync(this.api).put({ ...shortcut, name, url }, requireWorkspace(action.workspaceId));
        if (existing) Object.assign(existing, { name, url });
        else config.shortcuts.push(shortcut);
        if (tab) {
          const shortcut = existing || config.shortcuts[config.shortcuts.length - 1];
          session.opened[`${windowId}:${shortcut.id}`] = tab.id;
        }
        await this.save(config, session);
        break;
      }
      case "PAGE_MOVE": {
        const targetWorkspace = requireWorkspace(action.workspaceId);
        const keys = orderedPageKeys(
          config.shortcuts,
          config.apps,
          action.workspaceId,
          targetWorkspace.pageOrder,
        );
        // 两个页面行都必须属于当前工作区，避免用另一工作区的 ID 改写顺序。
        if (!keys.includes(action.source) || !keys.includes(action.target))
          throw new Error("页面行不存在或不属于当前工作区");
        if (action.source !== action.target) {
          const next = movePageKey(keys, action.source, action.target, action.after);
          targetWorkspace.pageOrder = next;
          // 恢复/重建工作区仍按 shortcuts 数组打开标签，保持与侧栏相同的顺序。
          const orderedShortcuts = next.flatMap((key) => {
            const parsed = parsePageKey(key);
            if (parsed?.kind !== "shortcut") return [];
            const item = config.shortcuts.find(
              (s) => s.id === parsed.id && s.workspaceId === action.workspaceId,
            );
            return item ? [item] : [];
          });
          let shortcutIndex = 0;
          config.shortcuts = config.shortcuts.map((s) =>
            s.workspaceId === action.workspaceId ? orderedShortcuts[shortcutIndex++] : s,
          );
          await this.save(config, session);
        }
        break;
      }
      case "SHORTCUT_MOVE_WORKSPACE": {
        const source = requireWorkspace(action.sourceWorkspaceId);
        const target = requireWorkspace(action.workspaceId);
        const shortcut = config.shortcuts.find((item) => item.id === action.id);
        if (!shortcut || shortcut.workspaceId !== source.id)
          throw new Error("收藏页面不存在或所属工作区已发生变化，请刷新后重试");
        if (source.id === target.id) break;
        if (config.shortcuts.some((item) => item.workspaceId === target.id && item.url === shortcut.url))
          throw new Error("该网址已在目标工作区收藏");
        const targetOrder = orderedPageKeys(config.shortcuts, config.apps, target.id, target.pageOrder);
        source.pageOrder = source.pageOrder?.filter((key) => key !== `shortcut:${shortcut.id}`);
        target.pageOrder = [...targetOrder, `shortcut:${shortcut.id}`];
        if (this.api.bookmarks) await new BookmarkSync(this.api).put({ ...shortcut, workspaceId: target.id }, target);
        shortcut.workspaceId = target.id;
        config.shortcuts = [...config.shortcuts.filter((item) => item.id !== shortcut.id), shortcut];
        for (const key of Object.keys(session.opened))
          if (key.slice(key.indexOf(":") + 1) === shortcut.id) delete session.opened[key];
        const saved = await this.savedTabs();
        for (const tab of saved) {
          if (tab.shortcutId === shortcut.id) {
            delete tab.shortcutId;
            delete tab.shortcutUrl;
          }
        }
        await this.api.storage.local.set({ savedTabs: saved });
        await this.save(config, session);
        break;
      }
      case "SHORTCUT_REMOVE":
        if (this.api.bookmarks) await new BookmarkSync(this.api).remove(action.id);
        config.shortcuts = config.shortcuts.filter((s) => s.id !== action.id);
        for (const key of Object.keys(session.opened))
          if (key.slice(key.indexOf(":") + 1) === action.id) delete session.opened[key];
        await this.save(config, session);
        break;
      case "SHORTCUT_OPEN": {
        const s = config.shortcuts.find((s) => s.id === action.id);
        if (!s) throw new Error("页面不存在");
        const opened = view.tabs.find((tab) => tab.workspaceId === s.workspaceId && tab.shortcutId === s.id);
        if (opened) {
          await this.activate(windowId, s.workspaceId);
          await this.api.tabs.update(opened.id, { active: true });
          break;
        }
        const saved = (await this.savedTabs()).filter((tab) => tab.workspaceId === s.workspaceId);
        const target = saved.find((tab) => tab.shortcutId === s.id && tab.shortcutUrl === s.url) || saved.find((tab) => tab.url === s.url);
        if (target)
          await this.resumeWorkspace(windowId, s.workspaceId, target.id);
        else await this.open(windowId, s.workspaceId, s.url, s.id);
        // 固定入口关闭后重开使用设定网址；上面的已打开分支继续保留当前浏览位置。
        const reopened = (await this.view(windowId)).tabs.find((tab) => tab.workspaceId === s.workspaceId && tab.shortcutId === s.id);
        if (reopened && reopened.url !== s.url)
          await this.api.tabs.update(reopened.id, { url: s.url, active: true });
        break;
      }
      case "WORKSPACE_RESTORE":
        requireWorkspace(action.id);
        await this.resumeWorkspace(windowId, action.id);
        for (const s of config.shortcuts.filter(
          (s) => s.workspaceId === action.id,
        ))
          await this.open(windowId, s.workspaceId, s.url, s.id);
        break;
      case "SETTINGS":
        config.settings = action.settings;
        await this.save(config, session);
        break;
      case "IMPORT": {
        const imported = validateConfig(action.config);
        await this.api.storage.local.set({ bookmarkLinks: { folders: {}, bookmarks: {} } });
        await this.save(imported, initialSession());
        await this.api.storage.local.set({ savedTabs: [], closedGroups: {} });
        break;
      }
      case "APP_LINK":
        requireWorkspace(action.workspaceId);
        config.apps = config.apps.filter(
          (a) =>
            !(a.appId === action.appId && a.workspaceId === action.workspaceId),
        );
        if (!action.remove)
          config.apps.push({
            appId: action.appId,
            workspaceId: action.workspaceId,
          });
        await this.save(config, session);
        break;
    }
    return this.view(originWindowId);
  }
  async activated(tabId: number, windowId: number) {
    await this.reconcileGroups(windowId);
    const view = await this.view(windowId),
      tab = view.tabs.find((t) => t.id === tabId && t.active);
    if (!tab?.workspaceId) return;
    const session = await this.session();
    session.active[windowId] = tab.workspaceId;
    session.recent[`${windowId}:${tab.workspaceId}`] = tabId;
    await this.api.storage.session.set({ runtime: session });
    const config = await this.config();
    const ws = config.workspaces.find((w) => w.id === tab.workspaceId);
    if (ws?.hidden) {
      delete ws.hidden;
      await this.save(config, session);
    }
  }
}
