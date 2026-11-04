import {
  type Action,
  type Config,
  type SavedTab,
  type View,
  validUrl,
  validateConfig,
} from "../../../../packages/contracts/workspace";
import { resolveLanguage } from "../i18n";
import { restoreNativeGroup, NativeGroupUnavailableError, type ClosedNativeGroup } from "./native-group-restore";

type Session = {
  bindings: { workspaceId: string; windowId: number; groupId: number }[];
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
  tabs: { id: number; url: string; title?: string; favicon?: string; active?: boolean }[];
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
    if (snapshot) {
      const key = `${group.windowId}:${snapshot.workspaceId}`;
      const remaining = await this.api.tabs.query({});
      // 侧栏逐页关闭与浏览器原生整组关闭不是同一个会话恢复路径。
      if (session.closedGroups[key]?.groupId !== group.id || session.closedGroups[key]?.eligible !== false)
        session.closedGroups[key] = { workspaceId: snapshot.workspaceId, windowId: group.windowId,
          groupId: group.id, urls: snapshot.tabs.map((tab) => tab.url), closedAt,
          eligible: !remaining.some((tab) => snapshot.tabs.some((old) => old.id === tab.id)) };
      if (session.closedGroups[key]?.eligible) {
        // 浏览器整组关闭也保留完整列表；取消分组仍有活标签，不生成归档。
        const previous = await this.savedTabs();
        const captured = snapshot.tabs.map((tab) => ({ id: crypto.randomUUID(), workspaceId: snapshot.workspaceId,
          url: tab.url, title: tab.title || tab.url, favicon: tab.favicon, active: tab.active || false }));
        await this.api.storage.local.set({ savedTabs: [
          ...previous.filter((tab) => tab.workspaceId !== snapshot.workspaceId), ...captured,
        ] });
      }
    }
    session.bindings = session.bindings.filter((b) => groups.some((g) => g.id === b.groupId))
      .map((b) => ({ ...b, windowId: groups.find((g) => g.id === b.groupId)!.windowId }));
    await this.api.storage.session.set({ runtime: session });
    await this.api.storage.local.set({ groupSnapshots: snapshots.filter((s) => s.groupId !== group.id) });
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
    await this.rememberBindings(windowId, config, session);
    return modified;
  }
  async rememberBindings(windowId: number, config: Config, session: Session) {
    const previous = ((await this.api.storage.local.get("groupSnapshots")).groupSnapshots || []) as GroupSnapshot[];
    const tabs = await this.api.tabs.query({ windowId });
    const current = session.bindings.filter((b) => b.windowId === windowId).map((b) => ({
      ...b, idsValid: true,
      tabs: tabs.filter((tab) => tab.groupId === b.groupId && tab.id !== undefined && (tab.pendingUrl || tab.url))
        .map((tab) => ({ id: tab.id!, url: (tab.pendingUrl || tab.url)!, title: tab.title,
          favicon: tab.favIconUrl, active: tab.active })),
    }));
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
    return {
      ...initialSession(),
      ...(((await this.api.storage.session.get("runtime"))
        .runtime as Partial<Session>) || {}),
    };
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
  async closeWorkspace(windowId: number, workspaceId: string, view: View) {
    const tabs = view.tabs.filter((tab) => tab.workspaceId === workspaceId);
    if (!tabs.length) return view;
    for (const tab of tabs) this.checkRestoreUrl(tab.url);
    const previous = await this.savedTabs();
    const session = await this.session();
    session.closedGroups[`${windowId}:${workspaceId}`] = { workspaceId, windowId, groupId: tabs[0].groupId,
      urls: tabs.map((tab) => tab.url), closedAt: Date.now(), eligible: false };
    await this.api.storage.session.set({ runtime: session });
    // 部分恢复后再次关闭时，已在保存记录中的标签不重复追加。
    const fresh = tabs.filter((tab) => !previous.some((saved) =>
      saved.workspaceId === workspaceId && session.opened[`${windowId}:saved:${saved.id}`] === tab.id));
    const captured = fresh.map((tab) => ({
      id: crypto.randomUUID(), workspaceId, title: tab.title, url: tab.url, restoreAsNewGroup: true,
      favicon: tab.favicon, active: tab.active,
    }));
    // 先完成持久化再关标签，存储失败时绝不关闭页面。
    await this.api.storage.local.set({ savedTabs: [...previous, ...captured] });
    try {
      await this.api.tabs.remove(tabs.map((tab) => tab.id));
    } catch (error) {
      // Chrome 可能只关闭了部分标签；只保留确实已关闭的条目供恢复。
      const remaining = await this.api.tabs.query({ windowId }).catch(() => undefined);
      if (remaining) await this.api.storage.local.set({ savedTabs: [
        ...previous,
        ...captured.filter((_tab, i) => !remaining.some((tab) => tab.id === fresh[i].id)),
      ] });
      throw error;
    }
    // 窗口内的最后一组关闭时，窗口本身也可能关闭。
    if (tabs.length === view.tabs.length)
      return { ...view, tabs: [], savedTabs: [...previous, ...captured] };
    return this.view(windowId);
  }
  private async requireOpenGroup(windowId: number, workspaceId: string) {
    await this.reconcileGroups(windowId);
    const groups = await this.api.tabGroups.query({ windowId });
    const session = await this.session();
    const key = `${windowId}:${workspaceId}`;
    if (session.bindings.some((b) => b.workspaceId === workspaceId && b.windowId === windowId && groups.some((g) => g.id === b.groupId))) return false;
    const workspace = (await this.config()).workspaces.find((w) => w.id === workspaceId);
    const closed = session.closedGroups[key];
    const restored = workspace && closed && await restoreNativeGroup(this.api, closed, workspace);
    if (!restored)
      throw new NativeGroupUnavailableError("原浏览器分组未打开，或关闭记录已无法确定。已保存的页面仍然保留。");
    session.bindings.push({ workspaceId, windowId: restored.windowId, groupId: restored.id });
    delete session.closedGroups[key];
    await this.api.storage.session.set({ runtime: session });
    return true;
  }
  async resumeWorkspace(windowId: number, workspaceId: string, savedTabId?: string, allowCreate = false) {
    const saved = (await this.savedTabs()).filter((tab) => tab.workspaceId === workspaceId);
    if (!saved.length) return;
    // 侧栏关闭已先保存页面，恢复时直接重建运行中的组；原生关闭优先恢复原组。
    const closed = (await this.session()).closedGroups[`${windowId}:${workspaceId}`];
    if (closed?.eligible === false || saved.every((tab) => tab.restoreAsNewGroup)) allowCreate = true;
    if (!allowCreate) await this.requireOpenGroup(windowId, workspaceId);
    if (savedTabId && !saved.some((tab) => tab.id === savedTabId)) throw new Error("保存的标签已不存在，请刷新后重试");
    for (const tab of saved) this.checkRestoreUrl(tab.url);
    const view = await this.view(windowId);
    const owned = view.tabs.filter((tab) => tab.workspaceId === workspaceId);
    const used = new Set<number>();
    let focusId: number | undefined;
    for (const tab of saved) {
      const session = await this.session();
      const key = `${windowId}:saved:${tab.id}`;
      const current = await this.api.tabs.query({ windowId });
      // 保存恢复进度；中途失败后重试时复用已经创建的标签，包括相同网址的多个实例。
      const progress = current.find((item) => item.id === session.opened[key] && (item.pendingUrl || item.url) === tab.url &&
        (item.groupId === -1 || session.bindings.some((b) => b.workspaceId === workspaceId && b.groupId === item.groupId)));
      const existing = progress || owned.find((item) => !used.has(item.id) && item.url === tab.url);
      const id = existing?.id ?? (await this.api.tabs.create({ windowId, url: tab.url, active: false })).id;
      if (id === undefined) throw new Error("标签创建失败，已保存的分组仍然保留，请重试");
      session.opened[key] = id;
      await this.api.storage.session.set({ runtime: session });
      await this.add(windowId, workspaceId, id, undefined, allowCreate);
      used.add(id);
      if (tab.id === savedTabId || (!savedTabId && (focusId === undefined || tab.active))) focusId = id;
    }
    await this.activate(windowId, workspaceId);
    if (focusId !== undefined) await this.api.tabs.update(focusId, { active: true });
    await this.api.storage.local.set({ savedTabs: (await this.savedTabs()).filter((tab) => tab.workspaceId !== workspaceId) });
    const session = await this.session();
    for (const tab of saved) delete session.opened[`${windowId}:saved:${tab.id}`];
    await this.api.storage.session.set({ runtime: session });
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
    // 只接受仍存在的本会话绑定；不按组名或 URL 猜测归属。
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
    await this.api.storage.session.set({ runtime: session });
    await this.rememberBindings(windowId, config, session);
    const activeId = config.workspaces.some(
      (w) => w.id === session.active[windowId],
    )
      ? session.active[windowId]
      : config.workspaces[0].id;
    const mappedTabs = tabs
      .filter((t) => t.id !== undefined)
      .map((t) => ({
        id: t.id!,
        title: t.title || "新标签页",
        url: t.pendingUrl || t.url || "about:blank",
        favicon: t.favIconUrl,
        active: t.active,
        loading: t.status === "loading",
        pinned: t.pinned,
        groupId: t.groupId,
        appId: Object.entries(session.opened).find(([key, id]) => key.startsWith(`${windowId}:app:`) && id === t.id)?.[0].slice(`${windowId}:app:`.length),
        workspaceId: session.bindings.find(
          (b) => b.windowId === windowId && b.groupId === t.groupId,
        )?.workspaceId,
      }));
    const iconSources = ((await this.api.storage.local.get("iconSources")).iconSources || {}) as View["iconSources"];
    let iconsChanged = false;
    for (const tab of mappedTabs) {
      if (!tab.favicon || tab.favicon.length > 8192 || !/^(https?:\/\/|data:image\/)/i.test(tab.favicon)) continue;
      const keys = config.shortcuts.filter((s) => s.workspaceId === tab.workspaceId && s.url === tab.url).map((s) => `page:${s.id}`);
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
      savedTabs: (await this.savedTabs()).filter((tab) => config.workspaces.some((w) => w.id === tab.workspaceId)),
      iconSources,
      unboundGroups: groups
        .filter(
          (g) =>
            g.windowId === windowId &&
            !session.bindings.some((b) => b.groupId === g.id),
        )
        .map((g) => ({
          id: g.id,
          title: g.title || "未命名分组",
          color: g.color,
          tabCount: tabs.filter((tab) => tab.groupId === g.id).length,
        })),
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
  async add(windowId: number, workspaceId: string, tabId: number, expectedGroupId?: number, allowCreate = true) {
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
    if (!binding && !allowCreate)
      throw new Error("原浏览器分组已关闭，请先重新打开原分组，再重试。");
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
  }
  async activate(windowId: number, id: string): Promise<number> {
    const view = await this.view(windowId);
    if (!view.config.workspaces.some((w) => w.id === id))
      throw new Error("工作区不存在");
    const fresh = await this.view(windowId),
      current = await this.session();
    current.active[windowId] = id;
    await this.api.storage.session.set({ runtime: current });
    const target = current.bindings.find(
      (b) => b.windowId === windowId && b.workspaceId === id,
    );
    if (target) {
      await this.api.tabGroups.update(target.groupId, { collapsed: false });
      const tabs = fresh.tabs.filter((t) => t.workspaceId === id);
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
  async closeApp(windowId: number, appId: string) {
    const session = await this.session();
    const key = `${windowId}:app:${appId}`;
    const tabId = session.opened[key];
    if (tabId === undefined) return;
    const tabs = await this.api.tabs.query({ windowId });
    if (tabs.some((tab) => tab.id === tabId)) await this.api.tabs.remove(tabId);
    delete session.opened[key];
    await this.api.storage.session.set({ runtime: session });
  }
  async openApp(windowId: number, appId: string, url: string) {
    validUrl(url);
    const session = await this.session();
    const key = `${windowId}:app:${appId}`;
    const tabs = await this.api.tabs.query({ windowId });
    const existing = tabs.find((tab) => tab.id === session.opened[key]);
    if (existing?.id !== undefined) {
      const current = existing.pendingUrl || existing.url;
      if (!current || new URL(current).origin !== new URL(url).origin) {
        await this.api.tabs.update(existing.id, { url, active: true });
      } else await this.api.tabs.update(existing.id, { active: true });
      return;
    }
    const tab = await this.api.tabs.create({ windowId, url, active: true });
    if (tab.id === undefined) throw new Error("标签创建失败");
    session.opened[key] = tab.id;
    await this.api.storage.session.set({ runtime: session });
  }
  async open(windowId: number, workspaceId: string, url: string, key: string, allowCreate = false) {
    validUrl(url);
    const restored = !allowCreate && await this.requireOpenGroup(windowId, workspaceId);
    const view = await this.view(windowId),
      session = await this.session();
    const existing =
      view.tabs.find(
        (t) =>
          t.id === session.opened[`${windowId}:${key}`] &&
          t.workspaceId === workspaceId &&
          t.url === url,
      ) ||
      view.tabs.find((t) => t.workspaceId === workspaceId && t.url === url);
    // 点击闲置固定入口也可唤醒整组；本次只恢复关闭前已打开的页面。
    if (restored && !existing) {
      await this.activate(windowId, workspaceId);
      return;
    }
    const tabId =
      existing?.id ??
      (await this.api.tabs.create({ windowId, url, active: false })).id;
    if (tabId === undefined) throw new Error("标签创建失败");
    await this.add(windowId, workspaceId, tabId, undefined, allowCreate);
    const next = await this.session();
    next.opened[`${windowId}:${key}`] = tabId;
    await this.api.storage.session.set({ runtime: next });
    await this.activate(windowId, workspaceId);
    await this.api.tabs.update(tabId, { active: true });
  }
  async execute(
    action: Exclude<Action, { type: "NATIVE" }>,
    windowId: number,
  ): Promise<View> {
    if (action.type === "VIEW") await this.reconcileGroups(windowId);
    const originWindowId = windowId;
    const view = await this.view(windowId),
      config = view.config,
      session = await this.session();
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
      case "WORKSPACE_SAVE": {
        const name = action.name.trim();
        if (!name || name.length > 60) throw new Error("名称应为 1–60 个字符");
        if (action.id) {
          Object.assign(requireWorkspace(action.id), {
            name,
            color: action.color,
          });
          for (const b of session.bindings.filter(
            (b) => b.workspaceId === action.id,
          ))
            await this.api.tabGroups.update(b.groupId, {
              title: name,
              color: action.color,
            });
        } else {
          const id = crypto.randomUUID();
          config.workspaces.push({
            id,
            name,
            color: action.color,
            createdAt: new Date().toISOString(),
          });
          session.active[windowId] = id;
        }
        await this.save(config, session);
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
        return this.closeWorkspace(windowId, action.id, view);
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
        config.shortcuts = config.shortcuts.filter(
          (s) => s.workspaceId !== action.id,
        );
        config.apps = config.apps.filter((a) => a.workspaceId !== action.id);
        session.bindings = session.bindings.filter(
          (b) => b.workspaceId !== action.id,
        );
        for (const key of Object.keys(session.active))
          if (session.active[key] === action.id)
            session.active[key] = config.workspaces[0].id;
        await this.save(config, session);
        await this.api.storage.local.set({ savedTabs: (await this.savedTabs()).filter((tab) => tab.workspaceId !== action.id) });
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
        const tab = requireTab(action.tabId);
        if (tab.workspaceId) await this.resumeWorkspace(windowId, tab.workspaceId);
        await this.api.tabs.update(action.tabId, { active: true });
        break;
      }
      case "TAB_REMOVE":
        requireTab(action.tabId);
        if (action.close) await this.api.tabs.remove(action.tabId);
        else await this.api.tabs.ungroup(action.tabId);
        break;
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
          action.id && config.shortcuts.find((s) => s.id === action.id);
        if (action.id && !existing) throw new Error("页面不存在");
        if (config.shortcuts.some((s) => s.workspaceId === action.workspaceId && s.url === url && s.id !== action.id))
          throw new Error("该网址已在当前工作区固定");
        if (existing) Object.assign(existing, { name, url });
        else
          config.shortcuts.push({
            id: crypto.randomUUID(),
            workspaceId: action.workspaceId,
            name,
            url,
          });
        await this.save(config, session);
        break;
      }
      case "SHORTCUT_MOVE": {
        requireWorkspace(action.workspaceId);
        const items = config.shortcuts.filter((s) => s.workspaceId === action.workspaceId);
        const source = items.findIndex((s) => s.id === action.id);
        const target = items.findIndex((s) => s.id === action.targetId);
        if (source < 0 || target < 0) throw new Error("固定页面不存在或不属于当前工作区");
        if (source === target) break;
        const [item] = items.splice(source, 1);
        const targetIndex = items.findIndex((s) => s.id === action.targetId);
        items.splice(targetIndex + (action.after ? 1 : 0), 0, item);
        let index = 0;
        config.shortcuts = config.shortcuts.map((s) => s.workspaceId === action.workspaceId ? items[index++] : s);
        await this.save(config, session);
        break;
      }
      case "SHORTCUT_REMOVE":
        config.shortcuts = config.shortcuts.filter((s) => s.id !== action.id);
        await this.save(config, session);
        break;
      case "SHORTCUT_OPEN": {
        const s = config.shortcuts.find((s) => s.id === action.id);
        if (!s) throw new Error("页面不存在");
        const saved = (await this.savedTabs()).filter((tab) => tab.workspaceId === s.workspaceId);
        if (saved.length)
          await this.resumeWorkspace(windowId, s.workspaceId, saved.find((tab) => tab.url === s.url)?.id);
        else await this.open(windowId, s.workspaceId, s.url, s.id);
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
        await this.save(imported, initialSession());
        await this.api.storage.local.set({ savedTabs: [] });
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
  }
}
