import { describe, expect, it, vi } from "vitest";
import { WorkspaceService } from "../apps/extension/src/background/workspace-service";
import { workspaceRows } from "../apps/extension/src/sidepanel/page-rows";
import {
  allocateRandomColors,
  colors,
  isAction,
  pickRandomColor,
  validateConfig,
  validUrl,
  type Config,
} from "../packages/contracts/workspace";

function fixture() {
  const local: Record<string, unknown> = {},
    session: Record<string, unknown> = {};
  let nextTab = 10,
    nextGroup = 10;
  let nextWindow = 3;
  const tabs = [
    {
      id: 1,
      windowId: 1,
      groupId: -1,
      url: "https://example.org/",
      title: "Example",
      active: true,
      pinned: false,
      index: 0,
    },
    {
      id: 2,
      windowId: 2,
      groupId: 20,
      url: "https://other.org/",
      title: "Other window",
      active: true,
      pinned: false,
      index: 0,
    },
  ];
  const groups = [
    { id: 20, windowId: 2, title: "Other", color: "blue", collapsed: false },
  ];
  const store = (data: Record<string, unknown>) => ({
    get: async (key: string) => structuredClone({ [key]: data[key] }),
    set: async (values: Record<string, unknown>) => {
      Object.assign(data, structuredClone(values));
    },
  });
  const api = {
    storage: { local: store(local), session: store(session) },
    windows: {
      get: async (id: number) => ({ id, type: "normal", incognito: false }),
      update: async (id: number) => ({ id }),
      create: async () => {
        const id = nextWindow++;
        const tab = {
          id: nextTab++,
          windowId: id,
          groupId: -1,
          url: "about:blank",
          title: "Blank",
          active: true,
          pinned: false,
          index: 0,
        };
        tabs.push(tab);
        return { id, tabs: [tab] };
      },
    },
    tabs: {
      move: async (
        id: number,
        options: { windowId?: number; index: number },
      ) => {
        const tab = tabs.find((t) => t.id === id)!;
        if (options.windowId !== undefined) {
          tab.windowId = options.windowId;
          tab.groupId = -1;
        }
        tab.index = options.index;
        return tab;
      },
      query: async (query: { windowId?: number }) =>
        structuredClone(
          tabs.filter(
            (t) =>
              query.windowId === undefined || t.windowId === query.windowId,
          ),
        ),
      get: async (id: number) =>
        structuredClone(tabs.find((t) => t.id === id)!),
      group: async (options: {
        groupId?: number;
        tabIds: number;
        createProperties?: { windowId: number };
      }) => {
        const tab = tabs.find((t) => t.id === options.tabIds)!;
        if (options.groupId === undefined) {
          const id = nextGroup++;
          groups.push({
            id,
            windowId: tab.windowId,
            title: "",
            color: "blue",
            collapsed: false,
          });
          tab.groupId = id;
        } else tab.groupId = options.groupId;
        return tab.groupId;
      },
      ungroup: async (ids: number | number[]) => {
        const affected = tabs.filter((t) => (Array.isArray(ids) ? ids : [ids]).includes(t.id));
        const groupIds = affected.map((tab) => tab.groupId);
        affected.forEach((tab) => (tab.groupId = -1));
        for (let i = groups.length - 1; i >= 0; i--)
          if (groupIds.includes(groups[i].id) && !tabs.some((tab) => tab.groupId === groups[i].id)) groups.splice(i, 1);
      },
      remove: async (ids: number | number[]) => {
        const values = Array.isArray(ids) ? ids : [ids];
        const affected = tabs.filter((tab) => values.includes(tab.id)).map((tab) => tab.groupId);
        for (let i = tabs.length - 1; i >= 0; i--)
          if (values.includes(tabs[i].id)) tabs.splice(i, 1);
        for (let i = groups.length - 1; i >= 0; i--)
          if (affected.includes(groups[i].id) && !tabs.some((tab) => tab.groupId === groups[i].id)) groups.splice(i, 1);
      },
      create: async (options: {
        windowId: number;
        url: string;
        active: boolean;
      }) => {
        const tab = {
          id: nextTab++,
          windowId: options.windowId,
          groupId: -1,
          url: options.url,
          title: options.url,
          active: options.active,
          pinned: false,
          index: tabs.length,
        };
        tabs.push(tab);
        return tab;
      },
      update: async (id: number, options: { active?: boolean; url?: string }) => {
        const tab = tabs.find((t) => t.id === id)!;
        if (options.active) tabs
          .filter((t) => t.windowId === tab.windowId)
          .forEach((t) => (t.active = false));
        Object.assign(tab, options);
        return tab;
      },
    },
    tabGroups: {
      move: async (
        id: number,
        options: { windowId?: number; index: number },
      ) => {
        const group = groups.find((g) => g.id === id)!;
        if (options.windowId !== undefined) {
          group.windowId = options.windowId;
          tabs
            .filter((t) => t.groupId === id)
            .forEach((t) => (t.windowId = options.windowId!));
        } else {
          const members = tabs.filter((t) => t.groupId === id),
            rest = tabs
              .filter((t) => t.windowId === group.windowId && t.groupId !== id)
              .sort((a, b) => a.index - b.index);
          rest.splice(options.index, 0, ...members);
          rest.forEach((t, i) => (t.index = i));
        }
        return group;
      },
      query: async (query: { windowId?: number }) =>
        structuredClone(
          groups.filter(
            (g) =>
              query.windowId === undefined || g.windowId === query.windowId,
          ),
        ),
      get: async (id: number) =>
        structuredClone(groups.find((g) => g.id === id)!),
      update: async (id: number, values: object) => {
        Object.assign(groups.find((g) => g.id === id)!, values);
      },
    },
  };
  return {
    service: new WorkspaceService(api as unknown as typeof chrome),
    api,
    tabs,
    groups,
    local,
    session,
  };
}
async function openApp(
  f: ReturnType<typeof fixture>,
  windowId: number,
  appId: string,
  url: string,
) {
  const workspaceId = (await f.service.view(windowId)).activeId;
  if (!(await f.service.config()).apps.some((link) => link.appId === appId && link.workspaceId === workspaceId))
    await f.service.execute({ type: "APP_LINK", appId, workspaceId }, windowId);
  await f.service.openApp(windowId, appId, url);
  return workspaceId;
}
describe("工作区持久化和分组", () => {
  it("初始化、重名、新建、编辑、排序；重建 service 保留业务配置", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    let v = await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "工作区", color: "green" },
      1,
    );
    const second = v.activeId;
    expect(second).not.toBe(first);
    v = await f.service.execute(
      { type: "WORKSPACE_SAVE", id: second, name: "研究", color: "orange" },
      1,
    );
    expect(v.config.workspaces[1].name).toBe("研究");
    await f.service.execute(
      { type: "WORKSPACE_REORDER", ids: [second, first] },
      1,
    );
    expect(
      (await new WorkspaceService(f.api as unknown as typeof chrome).config())
        .workspaces[0].id,
    ).toBe(second);
  });
  it("工作区改名同步关联的书签文件夹；失败时保留工作区名称", async () => {
    const f = fixture();
    const workspace = (await f.service.view(1)).config.workspaces[0];
    let title = workspace.name;
    const update = vi.fn(async (_id: string, changes: { title: string }) => { title = changes.title; return { id: "folder", title }; });
    Object.assign(f.api, { bookmarks: { get: async () => [{ id: "folder", title }], update } });
    f.local.bookmarkLinks = { folders: { [workspace.id]: "folder" }, bookmarks: {} };
    await f.service.execute({ type: "WORKSPACE_SAVE", id: workspace.id, name: "新名称", color: workspace.color }, 1);
    expect(title).toBe("新名称");
    update.mockRejectedValueOnce(new Error("书签更新失败"));
    await expect(f.service.execute({ type: "WORKSPACE_SAVE", id: workspace.id, name: "另一个名称", color: workspace.color }, 1)).rejects.toThrow("书签更新失败");
    expect((await f.service.config()).workspaces[0].name).toBe("新名称");
    expect(title).toBe("新名称");
  });
  it("书签文件夹改名同步工作区和关联标签组", async () => {
    const f = fixture();
    const workspace = (await f.service.view(1)).config.workspaces[0];
    const runtime = f.session.runtime as { bindings: { workspaceId: string; groupId: number; windowId: number }[] };
    runtime.bindings.push({ workspaceId: workspace.id, groupId: 20, windowId: 2 });
    f.local.bookmarkLinks = { folders: { [workspace.id]: "folder" }, bookmarks: {} };
    Object.assign(f.api, { bookmarks: { get: async () => [{ id: "folder", title: "浏览器名称" }] } });
    expect(await f.service.syncBookmarkFolderName("folder")).toBe(true);
    expect((await f.service.config()).workspaces[0].name).toBe("浏览器名称");
    expect(f.groups[0].title).toBe("浏览器名称");
    expect(await f.service.syncBookmarkFolderName("folder")).toBe(false);
    expect(await f.service.syncBookmarkFolderName("unrelated")).toBe(false);
  });
  it("固定页拖拽后 shortcuts 数组同步，恢复/重建工作区沿用新顺序", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    for (const name of ["A", "B", "C"]) {
      await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: first, name, url: `https://${name.toLowerCase()}.example/` }, 1);
    }
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: second, name: "其他", url: "https://other.example/" }, 1);
    const before = await f.service.config();
    const [a, b, c] = before.shortcuts.filter((s) => s.workspaceId === first);
    const other = before.shortcuts.find((s) => s.workspaceId === second)!;
    await f.service.execute({ type: "PAGE_MOVE", workspaceId: first, source: `shortcut:${a.id}`, target: `shortcut:${c.id}`, after: true }, 1);
    let saved = await new WorkspaceService(f.api as unknown as typeof chrome).config();
    expect(saved.shortcuts.filter((s) => s.workspaceId === first).map((s) => s.id)).toEqual([b.id, c.id, a.id]);
    expect(saved.shortcuts.find((s) => s.workspaceId === second)).toEqual(other);
    await f.service.execute({ type: "PAGE_MOVE", workspaceId: first, source: `shortcut:${a.id}`, target: `shortcut:${b.id}`, after: false }, 1);
    saved = await f.service.config();
    expect(saved.shortcuts.filter((s) => s.workspaceId === first).map((s) => s.id)).toEqual([a.id, b.id, c.id]);
  });
  it("移动固定页面保留原标签、顺序和信息，并拒绝目标重复网址", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    let view = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: first, name: "固定", url: f.tabs[0].url, tabId: 1 }, 1);
    const shortcut = view.config.shortcuts[0];
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: second, name: "重复", url: shortcut.url }, 1);
    await expect(f.service.execute({ type: "SHORTCUT_MOVE_WORKSPACE", id: shortcut.id, sourceWorkspaceId: first, workspaceId: second }, 1)).rejects.toThrow("该网址已在目标工作区收藏");
    const duplicate = (await f.service.config()).shortcuts.find((item) => item.workspaceId === second)!;
    await f.service.execute({ type: "SHORTCUT_REMOVE", id: duplicate.id }, 1);
    view = await f.service.execute({ type: "SHORTCUT_MOVE_WORKSPACE", id: shortcut.id, sourceWorkspaceId: first, workspaceId: second }, 1);
    expect(view.config.shortcuts.find((item) => item.id === shortcut.id)).toEqual({ ...shortcut, workspaceId: second });
    expect(view.tabs.find((tab) => tab.id === 1)?.workspaceId).toBe(first);
    expect(view.tabs.find((tab) => tab.id === 1)?.shortcutId).toBeUndefined();
    expect(view.config.workspaces.find((item) => item.id === second)?.pageOrder).toContain(`shortcut:${shortcut.id}`);
    await expect(f.service.execute({ type: "SHORTCUT_MOVE_WORKSPACE", id: shortcut.id, sourceWorkspaceId: first, workspaceId: second }, 1)).rejects.toThrow("所属工作区已发生变化");
  });
  it("固定页面与本地应用可在同一工作区交错排序并持久保存", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    for (const name of ["A", "B"])
      await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: first, name, url: `https://${name.toLowerCase()}.example/` }, 1);
    await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: second, name: "其他", url: "https://other.example/" }, 1);
    for (const appId of ["app-1", "app-2"])
      await f.service.execute({ type: "APP_LINK", appId, workspaceId: first }, 1);
    await f.service.execute({ type: "APP_LINK", appId: "app-other", workspaceId: second }, 1);
    const before = await f.service.config();
    const [a, b] = before.shortcuts.filter((shortcut) => shortcut.workspaceId === first);
    const keyA = `shortcut:${a.id}`;
    const keyB = `shortcut:${b.id}`;

    await f.service.execute({ type: "PAGE_MOVE", workspaceId: first, source: "app:app-2", target: keyA, after: false }, 1);
    let saved = await new WorkspaceService(f.api as unknown as typeof chrome).config();
    expect(saved.workspaces.find((w) => w.id === first)?.pageOrder).toEqual([
      "app:app-2", keyA, keyB, "app:app-1",
    ]);
    expect(saved.workspaces.find((w) => w.id === second)?.pageOrder).toBeUndefined();

    await f.service.execute({ type: "PAGE_MOVE", workspaceId: first, source: keyB, target: "app:app-1", after: true }, 1);
    saved = await f.service.config();
    expect(saved.workspaces.find((w) => w.id === first)?.pageOrder).toEqual([
      "app:app-2", keyA, "app:app-1", keyB,
    ]);

    await expect(f.service.execute({ type: "PAGE_MOVE", workspaceId: first, source: "app:missing", target: keyA, after: true }, 1))
      .rejects.toThrow("页面行不存在或不属于当前工作区");
    await expect(f.service.execute({ type: "PAGE_MOVE", workspaceId: first, source: "app:app-other", target: keyA, after: true }, 1))
      .rejects.toThrow("页面行不存在或不属于当前工作区");
  });
  it("切换只折叠绑定组，不修改其他窗口或用户分组", async () => {
    const f = fixture(),
      first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const v = await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "第二", color: "green" },
      1,
    );
    const tab = await f.api.tabs.create({
      windowId: 1,
      url: "https://two.org/",
      active: false,
    });
    await f.service.add(1, v.activeId, tab.id);
    f.local.config = { ...v.config, settings: { autoGroup: false, mode: "windows" } };
    expect((await f.service.config()).settings).toEqual({ autoGroup: false });
    expect(await f.service.activate(1, first)).toBe(1);
    expect(f.tabs.find((t) => t.id === 1)?.windowId).toBe(1);
    expect(f.tabs.find((t) => t.id === tab.id)?.windowId).toBe(1);
    expect(f.groups.find((g) => g.id === 10)?.collapsed).toBe(false);
    expect(f.groups.find((g) => g.id === 11)?.collapsed).toBe(true);
    expect(f.groups.find((g) => g.id === 20)?.collapsed).toBe(false);
    expect(f.tabs.find((t) => t.id === 1)?.active).toBe(true);
  });
  it("空白页加入指定工作区并激活", async () => {
    const f = fixture(), first = (await f.service.view(1)).activeId;
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    await f.service.execute({ type: "TAB_CREATE_BLANK", workspaceId: first }, 1);
    const view = await f.service.view(1);
    const blank = view.tabs.find((tab) => tab.active);
    expect(blank?.url).toBe("about:blank");
    expect(blank?.workspaceId).toBe(first);
    expect(view.activeId).toBe(first);
    expect(second).not.toBe(first);
    await expect(f.service.execute({ type: "TAB_CREATE_BLANK", workspaceId: "missing" }, 1)).rejects.toThrow("工作区不存在");
  });
  it("默认删除仅取消分组，不关闭标签；最后一个工作区不能删除", async () => {
    const f = fixture(),
      first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "第二", color: "green" },
      1,
    );
    const v = await f.service.execute(
      { type: "WORKSPACE_REMOVE", id: first, closeTabs: false },
      1,
    );
    expect(f.tabs.find((t) => t.id === 1)?.groupId).toBe(-1);
    expect(f.tabs).toHaveLength(3);
    await expect(
      f.service.execute(
        { type: "WORKSPACE_REMOVE", id: v.activeId, closeTabs: true },
        1,
      ),
    ).rejects.toThrow("至少保留");
  });
  it("删除工作区时支持根据 deleteBookmarks 选项清理或保留书签", async () => {
    const f = fixture();
    const ws1 = (await f.service.view(1)).activeId;
    await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二工作区", color: "green" }, 1);

    let removedTreeId = "";
    Object.assign(f.api, {
      bookmarks: {
        get: async (id: string) => [{ id, title: "工作区书签" }],
        removeTree: async (id: string) => { removedTreeId = id; },
      },
    });
    f.local.bookmarkLinks = { folders: { [ws1]: "folder-1" }, bookmarks: { "s-1": "b-1" } };
    const config = await f.service.config();
    config.shortcuts.push({ id: "s-1", workspaceId: ws1, name: "书签1", url: "https://example.org" });
    await f.api.storage.local.set({ config });

    await f.service.execute({ type: "WORKSPACE_REMOVE", id: ws1, closeTabs: false, deleteBookmarks: true }, 1);
    expect(removedTreeId).toBe("folder-1");
    const links = (f.local.bookmarkLinks as { folders: Record<string, string>; bookmarks: Record<string, string> });
    expect(links.folders[ws1]).toBeUndefined();
    expect(links.bookmarks["s-1"]).toBeUndefined();
  });
  it("新会话不凭 URL 或组名认领现存标签", async () => {
    const f = fixture(),
      id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    delete f.session.runtime;
    const v = await f.service.view(1);
    expect(v.tabs[0].workspaceId).toBeUndefined();
    expect(v.unboundGroups).toHaveLength(1);
    expect(f.tabs).toHaveLength(2);
  });
  it("添加页面不能迁移已分组的标签，显式移动仍可用", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const originalGroup = f.tabs[0].groupId;
    const second = (await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "娱乐", color: "green" }, 1,
    )).activeId;
    await expect(f.service.execute({ type: "TAB_ADD", workspaceId: second, tabId: 1 }, 1))
      .rejects.toThrow("已属于分组");
    expect(f.tabs[0].groupId).toBe(originalGroup);
    await expect(f.service.execute({ type: "TAB_MOVE_WORKSPACE", workspaceId: second, sourceWorkspaceId: second, tabId: 1 }, 1))
      .rejects.toThrow("归属已发生变化");
    await f.service.execute({ type: "TAB_MOVE_WORKSPACE", workspaceId: second, sourceWorkspaceId: first, tabId: 1 }, 1);
    expect((await f.service.view(1)).tabs.find((t) => t.id === 1)?.workspaceId).toBe(second);
  });
  it("关联记录丢失时只能恢复整个分组，并拒绝覆盖已有归属", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const groupId = f.tabs[0].groupId;
    delete f.session.runtime;
    await expect(f.service.execute({ type: "TAB_ADD", workspaceId: first, tabId: 1 }, 1))
      .rejects.toThrow("已属于分组");
    await f.service.execute({ type: "GROUP_ADOPT", workspaceId: first, groupId }, 1);
    expect((await f.service.view(1)).tabs.find((t) => t.id === 1)?.workspaceId).toBe(first);
    await expect(f.service.execute({ type: "GROUP_ADOPT", workspaceId: first, groupId }, 1))
      .rejects.toThrow("分组已关联");
    const otherGroup = await f.api.tabs.group({ tabIds: (await f.api.tabs.create({ windowId: 1, url: "https://other.test/", active: false })).id });
    await expect(f.service.execute({ type: "GROUP_ADOPT", workspaceId: first, groupId: otherGroup }, 1))
      .rejects.toThrow("工作区已有分组");
  });
  it("添加页面前重新检查标签是否已加入分组", async () => {
    const f = fixture();
    const id = (await f.service.view(1)).activeId;
    const get = f.api.tabs.get;
    f.api.tabs.get = async (tabId) => ({ ...await get(tabId), groupId: 42 });
    await expect(f.service.execute({ type: "TAB_ADD", workspaceId: id, tabId: 1 }, 1))
      .rejects.toThrow("标签分组已发生变化");
    expect(f.tabs[0].groupId).toBe(-1);
  });
  it("已有浏览器分组可以创建工作区并继续双向同步", async () => {
    const f = fixture();
    const groupId = await f.api.tabs.group({ tabIds: 1 });
    await f.api.tabGroups.update(groupId, { title: "已有分组", color: "purple" });
    expect((await f.service.view(1)).unboundGroups).toEqual([
      { id: groupId, title: "已有分组", color: "purple", tabCount: 1 },
    ]);
    let view = await f.service.execute({ type: "GROUP_IMPORT", groupId }, 1);
    const imported = view.tabs.find((t) => t.id === 1)!.workspaceId!;
    expect(view.config.workspaces.find((w) => w.id === imported)?.name).toBe("已有分组");
    expect(view.unboundGroups).toHaveLength(0);
    await expect(f.service.execute({ type: "GROUP_IMPORT", groupId }, 1))
      .rejects.toThrow("分组已关联");
    await f.api.tabGroups.update(groupId, { title: "浏览器修改", color: "green" });
    await f.service.syncGroups(1, undefined, false, groupId);
    view = await f.service.view(1);
    expect(view.config.workspaces.find((w) => w.id === imported)).toMatchObject({ name: "浏览器修改", color: "green" });
    await f.service.execute({ type: "WORKSPACE_SAVE", id: imported, name: "侧栏修改", color: "blue" }, 1);
    expect(f.groups.find((g) => g.id === groupId)).toMatchObject({ title: "侧栏修改", color: "blue" });
  });
  it("相同 URL 的未关联标签不会被擅自移动；本工作区已有实例可以复用", async () => {
    const f = fixture(),
      id = (await f.service.view(1)).activeId;
    await f.service.open(1, id, "https://example.org/", "saved", true);
    expect(f.tabs.filter((t) => t.windowId === 1)).toHaveLength(2);
    expect(f.tabs[0].groupId).toBe(-1);
    await f.service.open(1, id, "https://example.org/", "saved");
    expect(f.tabs.filter((t) => t.windowId === 1)).toHaveLength(2);
  });
  it("固定入口在关闭标签后保留，重新打开后取消固定不关闭标签", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    let view = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: "https://example.org/" }, 1);
    const shortcut = view.config.shortcuts[0];
    await expect(f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "重复", url: "https://example.org/" }, 1))
      .rejects.toThrow("已在当前工作区收藏");
    view = await f.service.execute({ type: "TAB_REMOVE", tabId: 1, close: true }, 1);
    expect(view.config.shortcuts).toContainEqual(shortcut);
    view = await f.service.execute({ type: "SHORTCUT_OPEN", id: shortcut.id }, 1);
    const reopened = view.tabs.find((t) => t.workspaceId === workspaceId && t.url === shortcut.url);
    expect(reopened).toBeDefined();
    view = await f.service.execute({ type: "SHORTCUT_REMOVE", id: shortcut.id }, 1);
    expect(view.config.shortcuts).toHaveLength(0);
    expect(view.tabs.some((t) => t.id === reopened!.id)).toBe(true);
  });
  it("固定页跳转后继续复用原标签，Worker 重启和额外标签不影响关联", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const originalUrl = f.tabs[0].url;
    const initial = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: originalUrl, tabId: 1 }, 1);
    const shortcut = initial.config.shortcuts[0];
    f.tabs[0].url = "https://example.org/conversation?id=123#reply";
    const extra = await f.api.tabs.create({ windowId: 1, url: originalUrl, active: true });
    await f.service.add(1, workspaceId, extra.id);
    const restarted = new WorkspaceService(f.api as unknown as typeof chrome);
    for (let i = 0; i < 2; i++) {
      const view = await restarted.execute({ type: "SHORTCUT_OPEN", id: shortcut.id }, 1);
      expect(view.tabs.find((tab) => tab.id === 1)).toMatchObject({ shortcutId: shortcut.id, active: true, url: "https://example.org/conversation?id=123#reply" });
      expect(view.tabs.find((tab) => tab.id === extra.id)?.shortcutId).toBeUndefined();
      expect(f.tabs.filter((tab) => tab.windowId === 1)).toHaveLength(2);
    }
    expect((await restarted.config()).shortcuts[0].url).toBe(originalUrl);
  });
  it("固定同网址的指定标签时绑定所选实例；页面变动或跨工作区请求被拒绝", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const extra = await f.api.tabs.create({ windowId: 1, url: f.tabs[0].url, active: false });
    await f.service.add(1, workspaceId, extra.id);
    await expect(f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "错误", url: "https://example.org/changed", tabId: extra.id }, 1)).rejects.toThrow("发生变化");
    const view = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "选中", url: extra.url, tabId: extra.id }, 1);
    expect(view.tabs.find((tab) => tab.id === extra.id)?.shortcutId).toBe(view.config.shortcuts[0].id);
    expect(view.tabs.find((tab) => tab.id === 1)?.shortcutId).toBeUndefined();
    expect(isAction({ type: "SHORTCUT_SAVE", workspaceId, name: "测试", url: extra.url, tabId: -1 })).toBe(false);
    await expect(f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "其他窗口", url: "https://other.org/", tabId: 2 }, 1)).rejects.toThrow("其他窗口");
  });
  it("收藏未分组标签时自动移入目标工作区并绑定", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    const view = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: f.tabs[0].url, tabId: 1 }, 1);
    const tab = view.tabs.find((t) => t.id === 1)!;
    expect(tab.workspaceId).toBe(workspaceId);
    expect(tab.groupId).not.toBe(-1);
    expect(tab.shortcutId).toBe(view.config.shortcuts[0].id);
    expect(view.config.shortcuts[0]).toMatchObject({ workspaceId, url: f.tabs[0].url });
  });
  it("收藏其他工作区的标签时移入目标工作区，原归属与旧关联释放", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const old = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: first, name: "旧收藏", url: f.tabs[0].url, tabId: 1 }, 1)).config.shortcuts[0];
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "娱乐", color: "green" }, 1)).activeId;
    const view = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: second, name: "新收藏", url: f.tabs[0].url, tabId: 1 }, 1);
    const created = view.config.shortcuts.find((s) => s.workspaceId === second)!;
    const tab = view.tabs.find((t) => t.id === 1)!;
    expect(tab.workspaceId).toBe(second);
    expect(tab.shortcutId).toBe(created.id);
    expect(created.id).not.toBe(old.id);
    const session = await f.service.session();
    expect(session.opened[`1:${old.id}`]).toBeUndefined();
    expect(session.opened[`1:${created.id}`]).toBe(1);
  });
  it("同站多个固定入口保持独立，跳转到另一入口的网址也不抢占", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const first = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "首页", url: f.tabs[0].url, tabId: 1 }, 1)).config.shortcuts[0];
    const other = await f.api.tabs.create({ windowId: 1, url: "https://example.org/grok", active: false });
    await f.service.add(1, workspaceId, other.id);
    const second = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "Grok", url: other.url, tabId: other.id }, 1)).config.shortcuts[1];
    f.tabs[0].url = second.url;
    other.url = first.url;
    await f.service.execute({ type: "SHORTCUT_OPEN", id: first.id }, 1);
    const view = await f.service.execute({ type: "SHORTCUT_OPEN", id: second.id }, 1);
    expect(view.tabs.find((tab) => tab.id === 1)?.shortcutId).toBe(first.id);
    expect(view.tabs.find((tab) => tab.id === other.id)).toMatchObject({ shortcutId: second.id, active: true });
    expect(view.tabs.filter((tab) => tab.workspaceId === workspaceId)).toHaveLength(2);
  });
  it("关闭跳转后的标签再打开使用原固定网址；改网址、取消固定均释放关联", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const initial = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: f.tabs[0].url, tabId: 1 }, 1);
    const shortcut = initial.config.shortcuts[0];
    f.tabs[0].url = "https://example.org/detail";
    const keep = await f.api.tabs.create({ windowId: 1, url: "https://keep.example/", active: false });
    await f.service.add(1, workspaceId, keep.id);
    await f.service.execute({ type: "TAB_REMOVE", tabId: 1, close: true }, 1);
    const reopened = await f.service.execute({ type: "SHORTCUT_OPEN", id: shortcut.id }, 1);
    expect(reopened.tabs.find((tab) => tab.shortcutId === shortcut.id)).toMatchObject({ url: shortcut.url });
    const previousId = reopened.tabs.find((tab) => tab.shortcutId === shortcut.id)!.id;
    await f.service.execute({ type: "SHORTCUT_SAVE", id: shortcut.id, workspaceId, name: "新网址", url: "https://example.org/new" }, 1);
    const edited = await f.service.execute({ type: "SHORTCUT_OPEN", id: shortcut.id }, 1);
    expect(edited.tabs.find((tab) => tab.id === previousId)?.shortcutId).toBeUndefined();
    expect(edited.tabs.find((tab) => tab.shortcutId === shortcut.id)?.url).toBe("https://example.org/new");
    const count = f.tabs.length;
    const unpinned = await f.service.execute({ type: "SHORTCUT_REMOVE", id: shortcut.id }, 1);
    expect(unpinned.tabs.every((tab) => !tab.shortcutId)).toBe(true);
    expect(f.tabs).toHaveLength(count);
  });
  it.each(["shortcut", "workspace"])("跳转后关闭工作区、丢失会话后打开：固定入口回原网址，显式恢复保留浏览位置（%s）", async (mode) => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const initial = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: f.tabs[0].url, tabId: 1 }, 1);
    const shortcut = initial.config.shortcuts[0];
    f.tabs[0].url = "https://example.org/detail?conversation=123";
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id: workspaceId }, 1);
    expect(closed.savedTabs[0]).toMatchObject({ shortcutId: shortcut.id, shortcutUrl: shortcut.url, url: "https://example.org/detail?conversation=123" });
    delete f.session.runtime;
    const restored = await f.service.execute(mode === "shortcut"
      ? { type: "SHORTCUT_OPEN", id: shortcut.id }
      : { type: "WORKSPACE_RESUME", id: workspaceId }, 1);
    const expectedUrl = mode === "shortcut" ? shortcut.url : "https://example.org/detail?conversation=123";
    expect(restored.tabs.find((tab) => tab.shortcutId === shortcut.id)?.url).toBe(expectedUrl);
    const count = f.tabs.length;
    const repeated = await f.service.execute({ type: "SHORTCUT_OPEN", id: shortcut.id }, 1);
    expect(repeated.tabs.find((tab) => tab.shortcutId === shortcut.id)?.url).toBe(expectedUrl);
    expect(f.tabs).toHaveLength(count);
  });
  it("浏览器重启换 ID 后按已恢复分组的唯一快照页面重建固定关联", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const initial = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: f.tabs[0].url, tabId: 1 }, 1);
    const shortcut = initial.config.shortcuts[0];
    f.tabs[0].url = "https://example.org/detail";
    await f.service.view(1);
    await f.service.invalidateGroupIds();
    delete f.session.runtime;
    const group = f.groups.find((item) => item.id === f.tabs[0].groupId)!;
    group.id = 100;
    f.tabs[0].id = 101;
    f.tabs[0].groupId = group.id;
    const restarted = new WorkspaceService(f.api as unknown as typeof chrome);
    const view = await restarted.execute({ type: "VIEW" }, 1);
    expect(view.tabs.find((tab) => tab.id === 101)).toMatchObject({ workspaceId, shortcutId: shortcut.id });
    await restarted.execute({ type: "SHORTCUT_OPEN", id: shortcut.id }, 1);
    expect(f.tabs.filter((tab) => tab.windowId === 1)).toHaveLength(1);
  });
  it("固定页面跳转后的图标缓存随标签更新，并在关闭后保留", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const tab = f.tabs[0] as typeof f.tabs[number] & { favIconUrl: string };
    tab.favIconUrl = "https://example.org/first.ico";
    let view = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: tab.url }, 1);
    const key = `page:${view.config.shortcuts[0].id}`;
    expect(view.iconSources[key]).toEqual({ pageUrl: tab.url, iconUrl: tab.favIconUrl });
    const originalUrl = tab.url;
    tab.url = "https://example.org/detail?conversation=123#reply";
    tab.favIconUrl = "https://example.org/new.ico";
    view = await f.service.view(1);
    expect(view.iconSources[key].iconUrl).toBe(tab.favIconUrl);
    view = await f.service.execute({ type: "TAB_REMOVE", tabId: 1, close: true }, 1);
    expect(view.iconSources[key]).toEqual({ pageUrl: tab.url, iconUrl: "https://example.org/new.ico" });
    expect(view.config.shortcuts[0].url).toBe(originalUrl);
    const restarted = new WorkspaceService(f.api as unknown as typeof chrome);
    expect((await restarted.view(1)).iconSources[key]).toEqual(view.iconSources[key]);
  });
  it("本地应用的图标地址在页面关闭后保留", async () => {
    const f = fixture();
    await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    const tab = f.tabs.find((item) => item.url === "http://127.0.0.1:5173/")! as typeof f.tabs[number] & { favIconUrl: string };
    tab.favIconUrl = "http://127.0.0.1:5173/favicon.ico";
    let view = await f.service.view(1);
    expect(view.iconSources["app:app-1"].iconUrl).toBe(tab.favIconUrl);
    view = await f.service.execute({ type: "TAB_REMOVE", tabId: tab.id, close: true }, 1);
    expect(view.iconSources["app:app-1"].iconUrl).toBe(tab.favIconUrl);
  });
  it("缓存本地应用图标图片并在更新时替换，页面关闭后仍可读取", async () => {
    const f = fixture();
    await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    const tab = f.tabs.find((item) => item.url === "http://127.0.0.1:5173/")! as typeof f.tabs[number] & { favIconUrl: string };
    tab.favIconUrl = "http://127.0.0.1:5173/favicon.svg";
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response("first", { headers: { "Content-Type": "image/svg+xml" } }))
      .mockResolvedValueOnce(new Response("updated", { headers: { "Content-Type": "image/svg+xml" } }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await f.service.cacheLocalAppIcon(tab.id)).toBe(true);
      expect((await f.service.view(1)).iconSources["app:app-1"].image).toBe("data:image/svg+xml;base64,Zmlyc3Q=");
      expect(await f.service.cacheLocalAppIcon(tab.id)).toBe(true);
      const view = await f.service.execute({ type: "TAB_REMOVE", tabId: tab.id, close: true }, 1);
      expect(view.iconSources["app:app-1"].image).toBe("data:image/svg+xml;base64,dXBkYXRlZA==");
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("不会为本地应用抓取外部或不同源的图标", async () => {
    const f = fixture();
    await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    const tab = f.tabs.find((item) => item.url === "http://127.0.0.1:5173/")! as typeof f.tabs[number] & { favIconUrl: string };
    tab.favIconUrl = "https://example.org/icon.png";
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await f.service.cacheLocalAppIcon(tab.id)).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("本地应用管理页保持全局，重复打开时复用并更新变化的地址", async () => {
    const f = fixture();
    await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    let view = await f.service.view(1);
    let appTab = view.tabs.find((tab) => tab.appId === "app-1")!;
    expect(appTab).toMatchObject({ url: "http://127.0.0.1:5173/", groupId: -1, workspaceId: undefined });
    expect(await f.service.isAppTab(1, appTab.id)).toBe(true);
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5174/");
    view = await f.service.view(1);
    expect(view.tabs.filter((tab) => tab.appId === "app-1")).toHaveLength(1);
    expect(view.tabs.find((tab) => tab.appId === "app-1")).toMatchObject({ id: appTab.id, url: "http://127.0.0.1:5174/" });
    await f.api.tabs.remove(appTab.id);
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5174/");
    appTab = (await f.service.view(1)).tabs.find((tab) => tab.appId === "app-1")!;
    expect(appTab.url).toBe("http://127.0.0.1:5174/");
  });
  it("同一应用加入多个工作区时只保留一个管理页和一份状态", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    for (const workspaceId of [first, second])
      await f.service.execute({ type: "APP_LINK", appId: "app-1", workspaceId }, 1);
    const url = "http://127.0.0.1:5173/";
    await f.service.openApp(1, "app-1", url);
    await f.service.openApp(1, "app-1", url);
    const view = await f.service.view(1);
    expect(view.tabs.filter((tab) => tab.appId === "app-1")).toHaveLength(1);
    expect((await f.service.config()).apps).toEqual([
      { appId: "app-1", workspaceId: first },
      { appId: "app-1", workspaceId: second },
    ]);
  });
  it("从工作区打开应用时将现有页面加入分组，并允许固定、移动和关闭", async () => {
    const f = fixture();
    const url = "http://127.0.0.1:5173/";
    const first = await openApp(f, 1, "app-1", url);
    const original = (await f.service.view(1)).tabs.find((tab) => tab.appId === "app-1")!;
    await f.service.openApp(1, "app-1", url, first);
    let view = await f.service.view(1);
    expect(view.tabs.find((tab) => tab.appId === "app-1")).toMatchObject({
      id: original.id, workspaceId: first, active: true,
    });
    view = await f.service.execute({
      type: "SHORTCUT_SAVE", workspaceId: first, tabId: original.id, url, name: "本地应用",
    }, 1);
    expect(view.tabs.find((tab) => tab.id === original.id)?.shortcutId).toBe(view.config.shortcuts[0].id);
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    view = await f.service.execute({
      type: "TAB_MOVE_WORKSPACE", sourceWorkspaceId: first, workspaceId: second, tabId: original.id,
    }, 1);
    expect(view.tabs.filter((tab) => tab.appId === "app-1")).toMatchObject([{ id: original.id, workspaceId: second }]);
    view = await f.service.execute({ type: "TAB_REMOVE", tabId: original.id, close: true }, 1);
    expect(view.tabs.some((tab) => tab.id === original.id)).toBe(false);
  });
  it("关闭或删除工作区只影响关联入口，不关闭应用管理页", async () => {
    const f = fixture();
    const first = await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    await f.service.execute({ type: "WORKSPACE_CLOSE", id: first }, 1);
    expect(f.tabs.some((tab) => tab.url === "http://127.0.0.1:5173/")).toBe(true);
    await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1);
    await f.service.execute({ type: "WORKSPACE_REMOVE", id: first, closeTabs: false }, 1);
    expect(f.tabs.some((tab) => tab.url === "http://127.0.0.1:5173/")).toBe(true);
    expect((await f.service.config()).apps).toHaveLength(0);
  });
  it("从某个工作区移除应用不关闭管理页，也不影响其他工作区", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    for (const workspaceId of [first, second])
      await f.service.execute({ type: "APP_LINK", appId: "app-1", workspaceId }, 1);
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    await f.service.execute({ type: "APP_LINK", appId: "app-1", workspaceId: first, remove: true }, 1);
    expect(f.tabs.some((tab) => tab.url === "http://127.0.0.1:5173/")).toBe(true);
    expect((await f.service.config()).apps).toEqual([{ appId: "app-1", workspaceId: second }]);
  });
  it("停止应用关闭所有窗口的管理页，保留工作区关联并允许重新打开", async () => {
    const f = fixture();
    await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    await openApp(f, 1, "app-2", "http://127.0.0.1:5175/");
    await openApp(f, 2, "app-1", "http://127.0.0.1:5173/");
    const tab = (await f.service.view(1)).tabs.find((tab) => tab.appId === "app-1")!;
    await f.service.closeApp("app-1");
    expect(f.tabs.some((item) => item.id === tab.id)).toBe(false);
    expect(f.tabs.some((item) => item.url === "http://127.0.0.1:5173/")).toBe(false);
    expect((await f.service.view(1)).tabs.some((tab) => tab.appId === "app-2")).toBe(true);
    expect((await f.service.config()).apps).toHaveLength(2);
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    const reopened = (await f.service.view(1)).tabs.find((tab) => tab.appId === "app-1")!;
    expect(reopened.id).not.toBe(tab.id);
    await f.service.closeApp("app-1");
    expect(await f.service.isAppTab(1, reopened.id)).toBe(false);
  });
  it("注销应用时清理所有工作区关联和管理页", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    for (const workspaceId of [first, second])
      await f.service.execute({ type: "APP_LINK", appId: "app-1", workspaceId }, 1);
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    await f.service.unlinkApp("app-1");
    expect((await f.service.config()).apps).toHaveLength(0);
    expect(f.tabs.some((tab) => tab.url === "http://127.0.0.1:5173/")).toBe(false);
  });
  it("应用管理页不能被当作普通页面添加到工作区", async () => {
    const f = fixture();
    await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    const tab = f.tabs.find((item) => item.url === "http://127.0.0.1:5173/")!;
    await expect(f.service.execute({ type: "TAB_ADD", workspaceId: second, tabId: tab.id }, 1))
      .rejects.toThrow("本地应用");
  });
  it("会话丢失但管理页仍打开时，重新打开复用同一页面", async () => {
    const f = fixture();
    await openApp(f, 1, "app-1", "http://127.0.0.1:5173/");
    const tab = f.tabs.find((item) => item.url === "http://127.0.0.1:5173/")!;
    delete f.session.runtime;
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    expect(f.tabs.filter((item) => item.url === "http://127.0.0.1:5173/")).toHaveLength(1);
    expect((await f.service.view(1)).tabs.find((item) => item.id === tab.id)?.appId).toBe("app-1");
  });
  it("会话丢失后按浏览器规范化地址复用管理页", async () => {
    const f = fixture();
    // Chrome 会把省略的根路径补成 /；会话键丢失后不应因此重复创建管理页。
    f.tabs[0].url = "http://127.0.0.1:5173/";
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173");
    expect(f.tabs.filter((item) => item.url.startsWith("http://127.0.0.1:5173"))).toHaveLength(1);
    expect((await f.service.view(1)).tabs.find((item) => item.id === f.tabs[0].id)?.appId).toBe("app-1");
  });
  it("固定标签和其他窗口拒绝加入，手工取消分组后不残留关联", async () => {
    const f = fixture(),
      id = (await f.service.view(1)).activeId;
    f.tabs[0].pinned = true;
    await expect(f.service.add(1, id, 1)).rejects.toThrow("取消固定");
    f.tabs[0].pinned = false;
    await expect(f.service.add(1, id, 2)).rejects.toThrow("当前窗口");
    await f.service.add(1, id, 1);
    f.tabs[0].groupId = -1;
    expect((await f.service.view(1)).tabs[0].workspaceId).toBeUndefined();
  });
});
const baseFixture = fixture;
describe("关闭分组后的安全恢复", () => {
  const fixture = () => {
    const f = baseFixture();
    const originalGet = f.api.storage.local.get;
    let initialized = false;
    f.api.storage.local.get = async (key: string) => {
      if (key === "config" && !initialized && !f.local.config) {
        initialized = true;
        const cfg = await f.service.config();
        cfg.settings.clearPagesOnGroupClose = false;
        f.local.config = cfg;
      }
      return originalGet(key);
    };
    return f;
  };
  it("两个窗口先后关闭同一工作区的分组，恢复最近一组后仍保留旧归档", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(), id = (await f.service.view(1)).activeId;
      const originalUrl = f.tabs[0].url;
      f.tabs[1].url = originalUrl;
      await f.service.add(1, id, 1);
      await f.service.add(2, id, 2);
      await f.service.view(1);
      await f.service.view(2);
      const first = structuredClone(f.groups.find((group) => group.id === f.tabs[0].groupId)!);
      const second = structuredClone(f.groups.find((group) => group.id === f.tabs[1].groupId)!);
      const secondTab = structuredClone(f.tabs[1]);
      await f.api.tabs.remove(1);
      await f.service.removeGroup(first as chrome.tabGroups.TabGroup);
      const [older] = await f.service.savedTabs();
      await f.api.tabs.remove(2);
      const closedAt = Date.now();
      await f.service.removeGroup(second as chrome.tabGroups.TabGroup, closedAt);
      // 重复收到关闭事件也不能追加一份相同归档。
      await f.service.removeGroup(second as chrome.tabGroups.TabGroup, closedAt);
      const archived = await f.service.savedTabs();
      expect(archived.map((tab) => tab.url)).toEqual([originalUrl, originalUrl]);
      expect(archived[0].id).toBe(older.id);

      const restore = vi.fn(async () => {
        f.groups.push({ ...second, id: 42 });
        f.tabs.push({ ...secondTab, id: 100, groupId: 42 });
      });
      Object.assign(f.api, { sessions: { restore, getRecentlyClosed: async () => [
        { lastModified: Math.floor(closedAt / 1000), tab: { url: originalUrl } },
      ] } });
      const pending = f.service.execute({ type: "WORKSPACE_RESUME", id, savedTabId: archived[1].id }, 2);
      await vi.advanceTimersByTimeAsync(3500);
      const recent = await pending;
      expect(restore).toHaveBeenCalledTimes(1);
      expect(recent.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.id)).toEqual([100]);
      expect(recent.savedTabs.map((tab) => tab.id)).toEqual([older.id]);

      const both = await f.service.execute({ type: "WORKSPACE_RESUME", id, savedTabId: older.id }, 2);
      expect(both.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual([originalUrl, originalUrl]);
      expect(both.savedTabs).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it.each([
    { clickIdle: false, reload: false, targetWindow: 1 },
    { clickIdle: true, reload: false, targetWindow: 1 },
    { clickIdle: false, reload: true, targetWindow: 1 },
    { clickIdle: true, reload: true, targetWindow: 3 },
  ])("直接恢复最近关闭整组（闲置入口=$clickIdle，重载=$reload，目标窗口=$targetWindow）", async ({ clickIdle, reload, targetWindow }) => {
    vi.useFakeTimers();
    try {
      const f = fixture(), id = (await f.service.view(1)).activeId;
      await f.service.add(1, id, 1);
      const second = await f.api.tabs.create({ windowId: 1, url: "https://second.example/", active: false });
      await f.service.add(1, id, second.id);
      await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: "https://example.org/" }, 1);
      f.tabs[0].url = "https://example.org/detail?conversation=123";
      const before = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "闲置", url: "https://idle.example/" }, 1);
      const native = structuredClone(f.groups.find((group) => group.windowId === 1)!);
      const closedTabs = structuredClone(f.tabs.filter((tab) => tab.groupId === native.id));
      const closedAt = Date.now();
      await f.api.tabs.remove(closedTabs.map((tab) => tab.id));
      // 侧栏刷新可能先清理绑定，关闭事件仍须从快照记住原组。
      await f.service.view(1);
      await f.service.removeGroup(native as chrome.tabGroups.TabGroup, closedAt);
      if (reload) f.session.runtime = undefined;
      expect((await f.service.view(1)).savedTabs.map((tab) => ({ title: tab.title, url: tab.url })))
        .toEqual(closedTabs.map((tab) => ({ title: tab.title, url: tab.url })));
      const restore = vi.fn(async () => {
        f.groups.push({ ...native, id: 42 });
        f.tabs.push(...closedTabs.map((tab, i) => ({ ...tab, id: 100 + i, groupId: 42 })));
        throw new Error("No active tab.");
      });
      Object.assign(f.api, { sessions: {
        restore,
        getRecentlyClosed: async () => closedTabs.map((tab) => ({ lastModified: Math.floor(closedAt / 1000), tab: { url: tab.url } })),
      } });
      const create = vi.spyOn(f.api.tabs, "create"), group = vi.spyOn(f.api.tabs, "group");
      const action = { type: "SHORTCUT_OPEN" as const, id: before.config.shortcuts[clickIdle ? 1 : 0].id };
      const service = new WorkspaceService(f.api as unknown as typeof chrome);
      const pending = service.execute(action, targetWindow);
      await vi.advanceTimersByTimeAsync(3500);
      const restored = await pending;
      expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url))
        .toEqual(closedTabs.map((tab, index) => !clickIdle && index === 0 ? before.config.shortcuts[0].url : tab.url));
      expect(restored.config.shortcuts).toHaveLength(2);
      if (!clickIdle) await service.execute(action, targetWindow);
      expect(restore).toHaveBeenCalledExactlyOnceWith();
      expect(create).not.toHaveBeenCalled();
      expect(group.mock.calls.every(([options]) => options.groupId === 42)).toBe(true);
      expect(f.groups.filter((item) => item.windowId === targetWindow)).toHaveLength(1);
      expect((await service.session()).bindings).toContainEqual({ workspaceId: id, windowId: targetWindow, groupId: 42 });
      expect(f.local.closedGroups).toEqual({});
    } finally { vi.useRealTimers(); }
  });

  it.each(["unrelated", "no-op", "legacy"])("重载后原组不可恢复时只重建点击的归档页，重复点击不额外打开：%s", async (reason) => {
    vi.useFakeTimers();
    try {
      const f = fixture(), id = (await f.service.view(1)).activeId;
      await f.service.add(1, id, 1);
      for (let i = 0; i < 2; i++) {
        const tab = await f.api.tabs.create({ windowId: 1, url: "https://duplicate.example/", active: false });
        await f.service.add(1, id, tab.id);
      }
      const before = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "闲置", url: "https://idle.example/" }, 1);
      const group = structuredClone(f.groups.find((item) => item.windowId === 1)!);
      const closedTabs = structuredClone(f.tabs.filter((tab) => tab.groupId === group.id));
      const closedAt = Date.now();
      await f.api.tabs.remove(closedTabs.map((tab) => tab.id));
      await f.service.removeGroup(group as chrome.tabGroups.TabGroup, closedAt);
      const archived = await f.service.savedTabs();
      f.session.runtime = undefined;
      if (reason === "legacy") delete f.local.closedGroups;
      const restore = vi.fn(async () => { throw new Error("No active tab."); });
      const recent = vi.fn(async () => closedTabs.map((tab) => ({
        lastModified: Math.floor(closedAt / 1000), tab: { url: reason === "unrelated" ? "https://unrelated.example/" : tab.url },
      })));
      Object.assign(f.api, { sessions: { restore, getRecentlyClosed: recent } });
      const service = new WorkspaceService(f.api as unknown as typeof chrome);
      const action = { type: "WORKSPACE_RESUME" as const, id, savedTabId: archived[1].id };
      const pending = service.execute(action, 1);
      await vi.advanceTimersByTimeAsync(3500);
      const restored = await pending;
      expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual([archived[1].url]);
      expect(restored.savedTabs.map((tab) => tab.id)).toEqual([archived[0].id, archived[2].id]);
      expect(restore).toHaveBeenCalledTimes(reason === "no-op" ? 1 : 0);
      expect(f.local.closedGroups).toEqual({});
      f.session.runtime = undefined;
      const repeated = await service.execute(action, 1);
      expect(repeated.tabs.map((tab) => tab.id)).toEqual(restored.tabs.map((tab) => tab.id));
      // 闲置固定入口只打开自身，不唤醒仍待恢复的页面。
      const idle = await service.execute({ type: "SHORTCUT_OPEN", id: before.config.shortcuts[0].id }, 1);
      expect(idle.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual([archived[1].url, "https://idle.example/"]);
      expect(idle.savedTabs).toHaveLength(2);
      expect(f.groups.filter((item) => item.windowId === 1)).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it("重建中途失败保留归档，重载后重试复用已打开页面并补齐重复网址", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const tab = await f.api.tabs.create({ windowId: 1, url: f.tabs[0].url, active: false });
    await f.service.add(1, id, tab.id);
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    const create = vi.spyOn(f.api.tabs, "create");
    create.mockImplementationOnce(create.getMockImplementation()!).mockRejectedValueOnce(new Error("标签创建失败"));
    await expect(f.service.execute({ type: "WORKSPACE_RESUME", id }, 1)).rejects.toThrow("标签创建失败");
    expect((await f.service.savedTabs()).map((item) => item.id)).toEqual([closed.savedTabs[1].id]);
    expect(f.tabs.filter((item) => item.windowId === 1)).toHaveLength(1);
    f.session.runtime = undefined;
    const restored = await f.service.execute({ type: "WORKSPACE_RESUME", id }, 1);
    expect(restored.tabs.filter((item) => item.workspaceId === id).map((item) => item.url)).toEqual(closed.savedTabs.map((item) => item.url));
    expect(restored.savedTabs).toEqual([]);
    expect(f.groups.filter((item) => item.windowId === 1)).toHaveLength(1);
  });

  it("原生只恢复部分页面时不叠加重建，重试复用该组补齐页面", async () => {
    vi.useFakeTimers();
    try {
      const f = fixture(), id = (await f.service.view(1)).activeId;
      await f.service.add(1, id, 1);
      const extra = await f.api.tabs.create({ windowId: 1, url: "https://second.example/", active: false });
      await f.service.add(1, id, extra.id);
      await f.service.view(1);
      const group = structuredClone(f.groups.find((item) => item.windowId === 1)!);
      const closedTabs = structuredClone(f.tabs.filter((tab) => tab.groupId === group.id));
      const closedAt = Date.now();
      await f.api.tabs.remove(closedTabs.map((tab) => tab.id));
      await f.service.removeGroup(group as chrome.tabGroups.TabGroup, closedAt);
      const restore = vi.fn(async () => {
        f.groups.push({ ...group, id: 42 });
        f.tabs.push({ ...closedTabs[0], id: 100, groupId: 42 });
        throw new Error("No active tab.");
      });
      Object.assign(f.api, { sessions: { restore, getRecentlyClosed: async () => closedTabs.map((tab) => ({
        lastModified: Math.floor(closedAt / 1000), tab: { url: tab.url },
      })) } });
      const create = vi.spyOn(f.api.tabs, "create");
      const rejected = expect(f.service.execute({ type: "WORKSPACE_RESUME", id }, 1)).rejects.toThrow("未能确认分组已完整恢复");
      await vi.advanceTimersByTimeAsync(3500);
      await rejected;
      expect(create).not.toHaveBeenCalled();
      expect(await f.service.savedTabs()).toHaveLength(2);
      const pendingPage = (await f.service.savedTabs())[1];
      const restored = await f.service.execute({ type: "WORKSPACE_RESUME", id, savedTabId: pendingPage.id }, 1);
      expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual(closedTabs.map((tab) => tab.url));
      expect(restore).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledTimes(1);
      expect(f.groups.filter((item) => item.windowId === 1).map((item) => item.id)).toEqual([42]);
      expect(restored.savedTabs).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it("原组和关闭凭据均不存在时直接打开固定页面，反复点击不增组", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const config = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: "https://example.org/" }, 1)).config;
    await f.api.tabs.remove(1);
    const create = vi.spyOn(f.api.tabs, "create"), group = vi.spyOn(f.api.tabs, "group");
    for (let i = 0; i < 3; i++)
      await f.service.execute({ type: "SHORTCUT_OPEN", id: config.shortcuts[0].id }, 1);
    const restored = await f.service.execute({ type: "WORKSPACE_RESTORE", id }, 1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(group).toHaveBeenCalled();
    expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual(["https://example.org/"]);
    expect(f.groups.filter((item) => item.windowId === 1)).toHaveLength(1);
  });

  it("原组已手动打开时直接关联复用，不创建页面或分组", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    const config = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: "https://example.org/" }, 1)).config;
    const nativeGroup = await f.api.tabs.group({ tabIds: 1 });
    await f.api.tabGroups.update(nativeGroup, { title: config.workspaces[0].name, color: config.workspaces[0].color });
    f.session.runtime = undefined;
    const create = vi.spyOn(f.api.tabs, "create"), group = vi.spyOn(f.api.tabs, "group");
    const restored = await f.service.execute({ type: "SHORTCUT_OPEN", id: config.shortcuts[0].id }, 1);
    expect(create).not.toHaveBeenCalled();
    expect(group.mock.calls.every(([options]) => options.groupId === nativeGroup)).toBe(true);
    expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.groupId)).toEqual([nativeGroup]);
    expect(f.groups.filter((item) => item.windowId === 1)).toHaveLength(1);
  });

  it.each(["sidebar", "native"])("点击固定入口只重建关联页，再次点击不会打开同网址的剩余归档：%s", async (source) => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const duplicate = await f.api.tabs.create({ windowId: 1, url: f.tabs[0].url, active: false });
    await f.service.add(1, id, duplicate.id);
    const before = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: f.tabs[0].url, tabId: 1 }, 1);
    f.tabs[0].url = "https://example.org/detail?conversation=123";
    duplicate.url = f.tabs[0].url;
    await f.service.view(1);
    const group = structuredClone(f.groups.find((item) => item.windowId === 1)!);
    if (source === "sidebar") await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    else {
      await f.api.tabs.remove([1, duplicate.id]);
      await f.service.removeGroup(group as chrome.tabGroups.TabGroup);
    }
    const closed = await f.service.view(1);
    const rows = workspaceRows(closed.tabs, closed.config.shortcuts, closed.savedTabs, closed.config.apps, id);
    expect(rows.find((row) => row.kind === "page" && row.shortcut?.id === before.config.shortcuts[0].id))
      .toEqual({ kind: "page", shortcut: before.config.shortcuts[0], tab: undefined });
    expect(closed.savedTabs).toHaveLength(2);
    f.session.runtime = undefined;
    const action = { type: "SHORTCUT_OPEN" as const, id: before.config.shortcuts[0].id };
    const first = await f.service.execute(action, 1);
    expect(first.tabs).toHaveLength(1);
    expect(first.tabs[0].url).toBe(before.config.shortcuts[0].url);
    expect(first.savedTabs).toHaveLength(1);
    expect(first.savedTabs[0].url).toBe("https://example.org/detail?conversation=123");
    const repeated = await f.service.execute(action, 1);
    expect(repeated.tabs.map((tab) => tab.id)).toEqual(first.tabs.map((tab) => tab.id));
    expect(repeated.savedTabs).toHaveLength(1);
  });

  it.each([false, true] as const)("关闭分组按设置处理普通页面（清空：%s）", async (clearPagesOnGroupClose) => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const pinned = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: "https://pinned.example/" }, 1);
    const tab = await f.api.tabs.create({ windowId: 1, url: "https://second.example/", active: false });
    await f.service.add(1, id, tab.id);
    const group = structuredClone(f.groups.find((item) => item.id === tab.groupId)!);
    const settings = { autoGroup: true, clearPagesOnGroupClose };
    await f.service.execute({ type: "SETTINGS", settings }, 1);
    const service = new WorkspaceService(f.api as unknown as typeof chrome);
    const view = await service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    await service.removeGroup(group as chrome.tabGroups.TabGroup);
    expect(view.config.settings).toEqual(settings);
    expect(view.tabs).toEqual([]);
    expect(view.config.shortcuts).toEqual(pinned.config.shortcuts);
    expect((await service.savedTabs()).map((item) => item.url)).toEqual(
      clearPagesOnGroupClose ? [] : ["https://example.org/", tab.url],
    );
  });

  it("清空模式删除已有的普通页面记录并保留固定入口记录", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const pinned = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: "https://example.org/" }, 1);
    await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    const before = await f.service.savedTabs();
    expect(before).toHaveLength(1);
    const tab = await f.api.tabs.create({ windowId: 1, url: "https://new.example/", active: false });
    await f.service.add(1, id, tab.id);
    await f.service.execute({ type: "SETTINGS", settings: { autoGroup: true, clearPagesOnGroupClose: true } }, 1);
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    expect(closed.config.shortcuts).toEqual(pinned.config.shortcuts);
    expect(workspaceRows(closed.tabs, closed.config.shortcuts, closed.savedTabs, closed.config.apps, id))
      .toEqual([{ kind: "page", shortcut: pinned.config.shortcuts[0], tab: undefined }]);
  });

  it("关闭分组时已消失的标签不会中断其他标签的关闭", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const missing = await f.api.tabs.create({ windowId: 1, url: "https://missing.example/", active: false });
    const last = await f.api.tabs.create({ windowId: 1, url: "https://last.example/", active: false });
    await f.service.add(1, id, missing.id);
    await f.service.add(1, id, last.id);
    const remove = f.api.tabs.remove;
    vi.spyOn(f.api.tabs, "remove").mockImplementation(async (ids) => {
      for (const tabId of Array.isArray(ids) ? ids : [ids]) {
        await remove(tabId);
        if (tabId === missing.id) throw new Error(`No tab with id: ${tabId}`);
      }
    });
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    expect(closed.tabs).toEqual([]);
    expect(closed.savedTabs.map((item) => item.url)).toEqual(["https://example.org/", missing.url, last.url]);
    expect(f.tabs.map((item) => item.id)).toEqual([2]);
  });

  it("关闭失败时只归档已关闭的标签，重试后不重复归档", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const tab = await f.api.tabs.create({ windowId: 1, url: "https://second.example/", active: false });
    await f.service.add(1, id, tab.id);
    const remove = f.api.tabs.remove;
    const spy = vi.spyOn(f.api.tabs, "remove").mockImplementation(async (ids) => {
      if (ids === 1) throw new Error("Could not close tab");
      await remove(ids);
    });
    const action = { type: "WORKSPACE_CLOSE", id } as const;
    await expect(f.service.execute(action, 1)).rejects.toThrow("Could not close tab");
    expect((await f.service.savedTabs()).map((item) => item.url)).toEqual([tab.url]);
    expect((await f.service.view(1)).tabs.map((item) => item.id)).toEqual([1]);
    spy.mockRestore();
    const closed = await f.service.execute(action, 1);
    expect(closed.savedTabs.map((item) => item.url)).toEqual([tab.url, "https://example.org/"]);
  });

  it("点击闲置固定入口重建时只打开该入口，原有归档全部保留", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const before = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "闲置", url: "https://idle.example/" }, 1);
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    f.session.runtime = undefined;
    const opened = await f.service.execute({ type: "SHORTCUT_OPEN", id: before.config.shortcuts[0].id }, 1);
    expect(opened.tabs.map((tab) => tab.url)).toEqual(["https://idle.example/"]);
    expect(opened.savedTabs.map((tab) => tab.id)).toEqual(closed.savedTabs.map((tab) => tab.id));
  });

  it("删除工作区和导入配置清除持久关闭凭据，重载后不会重新出现", async () => {
    const f = fixture(), first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    await f.service.execute({ type: "WORKSPACE_CLOSE", id: first }, 1);
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    await f.service.execute({ type: "WORKSPACE_REMOVE", id: first, closeTabs: false }, 1);
    f.session.runtime = undefined;
    expect((await f.service.session()).closedGroups).toEqual({});
    await f.service.execute({ type: "VIEW" }, 1);
    await f.service.execute({ type: "WORKSPACE_CLOSE", id: second }, 1);
    expect(Object.keys((await f.service.session()).closedGroups)).toHaveLength(1);
    await f.service.execute({ type: "IMPORT", config: await f.service.config() }, 1);
    f.session.runtime = undefined;
    expect((await f.service.session()).closedGroups).toEqual({});
    expect(await f.service.savedTabs()).toEqual([]);
  });

  it("未固定的待恢复页可按记录移除，重复网址、固定入口和其他工作区保持不变", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const pinned = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: f.tabs[0].url, tabId: 1 }, 1)).config.shortcuts[0];
    for (let i = 0; i < 2; i++) {
      const tab = await f.api.tabs.create({ windowId: 1, url: "https://x.com/post/123", active: false });
      await f.service.add(1, id, tab.id);
    }
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    const target = closed.savedTabs[1], duplicate = closed.savedTabs[2];
    const other = { ...target, id: "other-saved", workspaceId: "other-workspace" };
    await f.api.storage.local.set({ savedTabs: [...closed.savedTabs, other] });
    const remove = vi.spyOn(f.api.tabs, "remove"), create = vi.spyOn(f.api.tabs, "create");
    const action = { type: "SAVED_TAB_REMOVE" as const, workspaceId: id, id: target.id };
    const result = await f.service.execute(action, 1);
    expect(result.savedTabs.map((tab) => tab.id)).toEqual([closed.savedTabs[0].id, duplicate.id]);
    expect(result.config.shortcuts).toContainEqual(pinned);
    expect(await f.service.savedTabs()).toContainEqual(other);
    expect(remove).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    const restarted = new WorkspaceService(f.api as unknown as typeof chrome);
    await restarted.execute(action, 1);
    const restored = await restarted.execute({ type: "WORKSPACE_RESUME", id }, 1);
    expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual([pinned.url, duplicate.url]);
    expect(await restarted.savedTabs()).toEqual([other]);
  });
  it("移除最后一个归档页后条目消失，关联固定入口仍然保留", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const shortcut = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: f.tabs[0].url, tabId: 1 }, 1)).config.shortcuts[0];
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    const view = await f.service.execute({ type: "SAVED_TAB_REMOVE", workspaceId: id, id: closed.savedTabs[0].id }, 1);
    expect(view.savedTabs).toEqual([]);
    expect(view.config.shortcuts).toEqual([shortcut]);
    expect(await f.service.savedTabs()).toEqual([]);
  });
  it("编辑原生关闭组的归档后不通过原组恢复带回已移除的页面", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const extra = await f.api.tabs.create({ windowId: 1, url: "https://x.com/post/123", active: false });
    await f.service.add(1, id, extra.id);
    await f.service.view(1);
    const group = structuredClone(f.groups.find((item) => item.id === extra.groupId)!);
    await f.api.tabs.remove([1, extra.id]);
    await f.service.removeGroup(group as chrome.tabGroups.TabGroup);
    const archived = await f.service.savedTabs();
    expect((await f.service.session()).closedGroups[`${1}:${id}`]?.eligible).toBe(true);
    await expect(f.service.execute({ type: "SAVED_TAB_REMOVE", workspaceId: id, id: "missing" }, 1)).resolves.toBeDefined();
    expect((await f.service.session()).closedGroups[`${1}:${id}`]?.eligible).toBe(true);
    await f.service.execute({ type: "SAVED_TAB_REMOVE", workspaceId: id, id: archived[1].id }, 1);
    expect((await f.service.session()).closedGroups[`${1}:${id}`]).toBeUndefined();
    // 扩展重载后也不能重新取到已作废的原生关闭记录。
    f.session.runtime = undefined;
    const restore = vi.fn();
    Object.assign(f.api, { sessions: { restore } });
    const restored = await f.service.execute({ type: "WORKSPACE_RESUME", id }, 1);
    expect(restore).not.toHaveBeenCalled();
    expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual([archived[0].url]);
  });
  it("移除归档拒绝跨工作区操作", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    const target = { id: "saved-other", workspaceId: "other-workspace", title: "其他", url: "https://other.example/", active: false };
    await f.api.storage.local.set({ savedTabs: [target] });
    await expect(f.service.execute({ type: "SAVED_TAB_REMOVE", workspaceId: id, id: target.id }, 1)).rejects.toThrow("不属于此工作区");
    expect(await f.service.savedTabs()).toEqual([target]);
  });
  it("侧栏关闭后按点击逐页打开，同网址的其他归档保持可恢复，全部打开须显式操作", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "闲置", url: "https://idle.example/" }, 1);
    for (let i = 0; i < 22; i++) {
      const tab = await f.api.tabs.create({ windowId: 1, url: "https://duplicate.example/", active: false });
      await f.service.add(1, id, tab.id);
    }
    const closed = await f.service.execute({ type: "WORKSPACE_CLOSE", id }, 1);
    expect(closed.savedTabs).toHaveLength(23);
    expect(await f.service.savedTabs()).toEqual(closed.savedTabs);
    // 浏览器重启后运行时元数据消失，侧栏归档仍能通过页面点击恢复。
    f.session.runtime = undefined;
    const restored = await f.service.execute({ type: "WORKSPACE_RESUME", id, savedTabId: closed.savedTabs[1].id }, 1);
    expect(restored.tabs).toHaveLength(1);
    expect(restored.tabs.some((tab) => tab.url === "https://idle.example/")).toBe(false);
    expect(restored.savedTabs).toHaveLength(22);
    const repeated = await f.service.execute({ type: "WORKSPACE_RESUME", id, savedTabId: closed.savedTabs[1].id }, 1);
    expect(repeated.tabs.map((tab) => tab.id)).toEqual(restored.tabs.map((tab) => tab.id));
    const next = await f.service.execute({ type: "WORKSPACE_RESUME", id, savedTabId: closed.savedTabs[2].id }, 1);
    expect(next.tabs.filter((tab) => tab.url === "https://duplicate.example/")).toHaveLength(2);
    expect(next.savedTabs).toHaveLength(21);
    f.session.runtime = undefined;
    const afterReload = await f.service.execute({ type: "WORKSPACE_RESUME", id, savedTabId: closed.savedTabs[3].id }, 1);
    expect(afterReload.tabs.filter((tab) => tab.url === "https://duplicate.example/")).toHaveLength(3);
    expect(afterReload.savedTabs).toHaveLength(20);
    const focused = await f.service.execute({ type: "TAB_FOCUS", tabId: afterReload.tabs[0].id }, 1);
    expect(focused.tabs).toHaveLength(3);
    expect(focused.savedTabs).toHaveLength(20);
    const all = await f.service.execute({ type: "WORKSPACE_RESTORE", id }, 1);
    expect(all.tabs).toHaveLength(24);
    expect(all.savedTabs).toEqual([]);
    expect(f.groups.filter((item) => item.windowId === 1)).toHaveLength(1);
  });
});

describe("配置与消息边界", () => {
  it("拒绝脚本地址、嵌入凭证、未知动作和额外命令字段", () => {
    for (const url of [
      "javascript:alert(1)",
      "file:///a",
      "https://user:pass@example.org",
    ])
      expect(() => validUrl(url)).toThrow();
    expect(isAction({ type: "NATIVE", method: "PICK_DIRECTORY" })).toBe(true);
    expect(isAction({ type: "WORKSPACE_HIDE", id: "ws-1" })).toBe(true);
    expect(isAction({ type: "SAVED_TAB_REMOVE", workspaceId: "ws-1", id: "saved-1" })).toBe(true);
    expect(isAction({ type: "SAVED_TAB_REMOVE", id: "saved-1" })).toBe(false);
    expect(isAction({ type: "SAVED_TAB_REMOVE", workspaceId: "ws-1", id: "saved-1", closeTabs: true })).toBe(false);
    expect(isAction({ type: "WORKSPACE_UNHIDE", id: "ws-1", restoreAndActivate: true })).toBe(true);
    expect(isAction({ type: "PAGE_MOVE", workspaceId: "ws-1", source: "shortcut:a", target: "app:b", after: true })).toBe(true);
    expect(isAction({ type: "PAGE_MOVE", workspaceId: "ws-1", source: "", target: "app:b", after: true })).toBe(false);
    expect(isAction({ type: "PAGE_MOVE", workspaceId: "ws-1", source: "shortcut:a", target: "app:b", after: true, command: "x" })).toBe(false);
    expect(isAction({ type: "VIEW", command: "cmd.exe" })).toBe(false);
    expect(
      isAction({ type: "NATIVE", method: "RUN_COMMAND", appId: "test" }),
    ).toBe(false);
    expect(isAction({ type: "TAB_ADD", workspaceId: "x", tabId: -1 })).toBe(
      false,
    );
    expect(isAction({ type: "WORKSPACE_REMOVE", id: "w1", closeTabs: false, deleteBookmarks: true })).toBe(true);
    expect(isAction({ type: "WORKSPACE_REMOVE", id: "w1", closeTabs: false, deleteBookmarks: "true" })).toBe(false);
  });
  it("导入不携带运行时 IDs 或命令，非法归属拒绝", async () => {
    const f = fixture(),
      config = await f.service.config();
    const clean = validateConfig({ ...config, command: "secret", tabId: 99 });
    expect(clean).toEqual(config);
    expect(() =>
      validateConfig({
        ...config,
        shortcuts: [
          { id: "s", workspaceId: "missing", name: "x", url: "https://a.org" },
        ],
      }),
    ).toThrow();
    expect(() =>
      validateConfig({
        ...config,
        workspaces: [config.workspaces[0], config.workspaces[0]],
      }),
    ).toThrow();
    expect((clean as Config & { command?: string }).command).toBeUndefined();
  });
  it("导入配置时清洗 pageOrder，只保留本工作区已有的页面行", () => {
    const config = validateConfig({
      version: 1,
      workspaces: [
        {
          id: "w1",
          name: "一",
          color: "blue",
          createdAt: "2026-01-01",
          pageOrder: ["app:app-1", "app:app-1", "shortcut:s1", "app:other", 42],
        },
        {
          id: "w2",
          name: "二",
          color: "green",
          createdAt: "2026-01-01",
          pageOrder: ["shortcut:s1"],
        },
      ],
      shortcuts: [{ id: "s1", workspaceId: "w1", name: "A", url: "https://a.example/" }],
      apps: [{ appId: "app-1", workspaceId: "w1" }],
      settings: { autoGroup: false },
    } as unknown as Config);
    expect(config.workspaces[0].pageOrder).toEqual(["app:app-1", "shortcut:s1"]);
    expect(config.workspaces[1].pageOrder).toBeUndefined();
  });
});

describe("浏览器分组双向同步", () => {
  it("扩展重载后按本次浏览器会话的分组 ID 恢复关联", async () => {
    const f = fixture();
    const id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.view(1);
    await f.api.tabGroups.update(f.tabs[0].groupId, { title: "浏览器改名", color: "green" });
    delete f.session.runtime;
    const view = await f.service.execute({ type: "VIEW" }, 1);
    expect(view.tabs.find((t) => t.id === 1)?.workspaceId).toBe(id);
    expect(view.config.workspaces).toHaveLength(1);
    expect(view.config.workspaces[0]).toMatchObject({ name: "浏览器改名", color: "green" });
  });
  it("浏览器重启后忽略旧 ID，只按唯一名称和颜色恢复", async () => {
    const f = fixture();
    const id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.view(1);
    await f.service.invalidateGroupIds();
    delete f.session.runtime;
    await f.api.tabGroups.update(f.tabs[0].groupId, { title: "不同的新分组", color: "green" });
    f.tabs[0].url = "https://new.test/";
    const view = await f.service.execute({ type: "VIEW" }, 1);
    expect(view.tabs.find((t) => t.id === 1)?.workspaceId).not.toBe(id);
    expect(view.config.workspaces).toHaveLength(2);
    expect(view.config.workspaces.find((w) => w.id === id)?.name).toBe("工作区");
  });
  it("浏览器重启后名称和颜色唯一匹配时恢复旧工作区", async () => {
    const f = fixture();
    const id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.view(1);
    await f.service.invalidateGroupIds();
    delete f.session.runtime;
    const view = await f.service.execute({ type: "VIEW" }, 1);
    expect(view.tabs.find((t) => t.id === 1)?.workspaceId).toBe(id);
    expect(view.config.workspaces).toHaveLength(1);
  });
  it("重名或同色分组有歧义时不猜测原有工作区", async () => {
    const f = fixture();
    const id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.view(1);
    await f.service.invalidateGroupIds();
    delete f.session.runtime;
    const tab = await f.api.tabs.create({ windowId: 1, url: "https://example.org/", active: false });
    const other = await f.api.tabs.group({ tabIds: tab.id });
    await f.api.tabGroups.update(other, { title: "工作区", color: "blue" });
    const view = await f.service.execute({ type: "VIEW" }, 1);
    expect(view.config.workspaces).toHaveLength(3);
    expect(view.tabs.filter((t) => t.groupId !== -1 && t.workspaceId === id)).toHaveLength(0);
    expect(view.unboundGroups).toHaveLength(0);
  });
  it("名称变化后可用唯一页面集合恢复工作区", async () => {
    const f = fixture();
    const id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.view(1);
    await f.service.invalidateGroupIds();
    delete f.session.runtime;
    await f.api.tabGroups.update(f.tabs[0].groupId, { title: "改名", color: "green" });
    const view = await f.service.execute({ type: "VIEW" }, 1);
    expect(view.tabs.find((t) => t.id === 1)?.workspaceId).toBe(id);
  });
  it("同一工作区的多个组进入同一窗口时，以触发编辑的组为准，不反向回写旧名称", async () => {
    const f = fixture(),
      id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.add(2, id, 2);
    await f.api.tabGroups.move(10, { windowId: 2, index: 0 });
    await f.api.tabGroups.update(11, { title: "最新编辑", color: "green" });
    await f.service.syncGroups(2, undefined, false, 11);
    expect((await f.service.config()).workspaces[0].name).toBe("最新编辑");
    expect(f.groups.find((g) => g.id === 10)?.title).toBe("最新编辑");
    await f.service.syncGroups(2, undefined, false, 10);
    expect((await f.service.config()).workspaces[0].name).toBe("最新编辑");
  });
  it("插件新建工作区会创建真实分组；自身 onCreated 不重复建工作区", async () => {
    const f = fixture();
    await f.service.view(1);
    const view = await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "开发", color: "green" },
      1,
    );
    const group = f.groups.find((g) => g.windowId === 1)!;
    expect(group).toMatchObject({ title: "开发", color: "green" });
    await f.service.syncGroups(1, group.id);
    expect((await f.service.config()).workspaces).toHaveLength(2);
    expect((await f.service.view(1)).activeId).toBe(view.activeId);
  });
  it("浏览器新建、改名、改色同步；重复事件保持幂等", async () => {
    const f = fixture();
    const groupId = await f.api.tabs.group({ tabIds: 1 });
    await f.api.tabGroups.update(groupId, {
      title: "浏览器分组",
      color: "green",
    });
    await f.service.syncGroups(1, groupId);
    await f.service.syncGroups(1, groupId);
    let view = await f.service.view(1);
    const id = view.tabs.find((t) => t.id === 1)!.workspaceId!;
    expect(view.config.workspaces.filter((w) => w.id === id)).toHaveLength(1);
    await f.api.tabGroups.update(groupId, { title: "研究", color: "orange" });
    await f.service.syncGroups(1);
    view = await f.service.view(1);
    expect(view.config.workspaces.find((w) => w.id === id)).toMatchObject({
      name: "研究",
      color: "orange",
    });
    await f.service.execute(
      { type: "WORKSPACE_SAVE", id, name: "设计", color: "blue" },
      1,
    );
    await f.service.syncGroups(1);
    expect(
      (await f.service.config()).workspaces.find((w) => w.id === id)?.name,
    ).toBe("设计");
    expect(f.groups.find((g) => g.id === groupId)).toMatchObject({
      title: "设计",
      color: "blue",
    });
  });
  it("跨窗口传播同一工作区的名称颜色；普通未关联组不受影响", async () => {
    const f = fixture(),
      id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.add(2, id, 2);
    await f.api.tabGroups.update(10, { title: "同步名称", color: "green" });
    await f.service.syncGroups(1);
    expect(f.groups.find((g) => g.id === 11)).toMatchObject({
      title: "同步名称",
      color: "green",
    });
    expect(f.groups.find((g) => g.id === 20)?.title).toBe("Other");
  });
  it("浏览器激活标签同步选中项；移除分组保留工作区及其入口", async () => {
    const f = fixture(),
      first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    await f.service.execute(
      {
        type: "SHORTCUT_SAVE",
        workspaceId: first,
        name: "保存页面",
        url: "https://example.org/",
      },
      1,
    );
    await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "第二", color: "green" },
      1,
    );
    await f.api.tabs.update(1, { active: true });
    await f.service.activated(1, 1);
    expect((await f.service.view(1)).activeId).toBe(first);
    await f.service.execute({ type: "APP_LINK", appId: "app-1", workspaceId: first }, 1);
    const group = f.groups.find((g) => g.id === 10)!;
    f.groups.splice(
      f.groups.findIndex((g) => g.id === 10),
      1,
    );
    f.tabs[0].groupId = -1;
    // 标签事件触发的 VIEW 可能先清除 session 绑定。
    await f.service.execute({ type: "VIEW" }, 1);
    expect(await f.service.removeGroup(group as chrome.tabGroups.TabGroup)).toBe(true);
    const view = await f.service.view(1);
    expect(view.tabs[0].workspaceId).toBeUndefined();
    expect(view.config.workspaces.some((w) => w.id === first)).toBe(true);
    expect(view.config.shortcuts).toHaveLength(1);
    expect(view.config.apps).toHaveLength(1);
    expect(view.activeId).toBe(view.config.workspaces[0].id);
    expect(f.local.groupSnapshots).not.toEqual(expect.arrayContaining([expect.objectContaining({ workspaceId: first })]));
    expect(await f.service.removeGroup(group as chrome.tabGroups.TabGroup)).toBe(false);
    expect((await f.service.config()).workspaces).toHaveLength(2);
  });
  it("关闭最后一个标签后保留原工作区", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const group = f.groups.find((g) => g.id === 10)!;
    f.groups.splice(f.groups.indexOf(group), 1);
    await f.api.tabs.remove(1);
    expect(await f.service.removeGroup(group as chrome.tabGroups.TabGroup)).toBe(true);
    const view = await f.service.execute({ type: "VIEW" }, 1);
    expect(view.config.workspaces).toHaveLength(1);
    expect(view.config.workspaces[0]).toMatchObject({ name: "工作区", color: "blue" });
    expect(view.activeId).toBe(id);
  });
  it.each([false, true])("侧栏关闭最后一页不生成整组归档（固定=%s）", async (pinned) => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    if (pinned) await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "Example", url: "https://example.org/", tabId: 1 }, 1);
    const group = structuredClone(f.groups.find((g) => g.id === 10)!);
    await f.service.execute({ type: "TAB_REMOVE", tabId: 1, close: true }, 1);
    await f.service.removeGroup(group as chrome.tabGroups.TabGroup);
    const view = await f.service.view(1);
    expect(view.tabs.some((tab) => tab.id === 1)).toBe(false);
    expect(view.savedTabs).toEqual([]);
    expect(view.config.shortcuts).toHaveLength(pinned ? 1 : 0);
  });
  it("同一工作区在其他窗口仍有分组时保留工作区和固定入口", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.service.add(2, id, 2);
    await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "保存页面", url: "https://example.org/" }, 1);
    const group = f.groups.find((g) => g.id === 10)!;
    f.groups.splice(f.groups.indexOf(group), 1);
    f.tabs[0].groupId = -1;
    expect(await f.service.removeGroup(group as chrome.tabGroups.TabGroup)).toBe(true);
    const view = await f.service.view(2);
    expect(view.config.workspaces[0].id).toBe(id);
    expect(view.config.shortcuts).toHaveLength(1);
    expect(view.tabs.find((t) => t.id === 2)?.workspaceId).toBe(id);
  });
  it("跨窗口移动触发的移除事件不会删除工作区", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const group = structuredClone(f.groups.find((g) => g.id === 10)!);
    await f.api.tabGroups.move(group.id, { windowId: 2, index: 0 });
    expect(await f.service.removeGroup(group as chrome.tabGroups.TabGroup)).toBe(false);
    await f.service.reconcileGroups(2);
    expect((await f.service.view(2)).tabs.find((t) => t.id === 1)?.workspaceId).toBe(id);
  });
  it("窗口已经关闭时不因分组移除而删除持久配置", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const group = f.groups.find((g) => g.id === 10)!;
    f.groups.splice(f.groups.indexOf(group), 1);
    f.api.windows.get = async () => { throw new Error("No window"); };
    expect(await f.service.removeGroup(group as chrome.tabGroups.TabGroup)).toBe(false);
    expect((await f.service.config()).workspaces[0].id).toBe(id);
  });
  it("扩展重载后可用有效快照处理删除；浏览器重启后不使用旧分组 ID", async () => {
    for (const restarted of [false, true]) {
      const f = fixture(), id = (await f.service.view(1)).activeId;
      await f.service.add(1, id, 1);
      await f.service.view(1);
      const group = f.groups.find((g) => g.id === 10)!;
      f.groups.splice(f.groups.indexOf(group), 1);
      f.tabs[0].groupId = -1;
      delete f.session.runtime;
      if (restarted) await f.service.invalidateGroupIds();
      await f.service.removeGroup(group as chrome.tabGroups.TabGroup);
      expect((await f.service.config()).workspaces.some((w) => w.id === id)).toBe(true);
    }
  });
  it("跨分组激活时同步工作区，并忽略过期事件和未分组标签", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const second = (await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1,
    )).activeId;
    const secondTab = f.tabs.find((tab) => tab.groupId === 11)!;
    await f.api.tabs.update(1, { active: true });
    await f.service.activated(1, 1);
    expect((await f.service.view(1)).activeId).toBe(first);
    await f.api.tabs.update(secondTab.id, { active: true });
    await f.service.activated(secondTab.id, 1);
    expect((await f.service.view(1)).activeId).toBe(second);
    await f.service.activated(1, 1);
    expect((await f.service.view(1)).activeId).toBe(second);
    const ungrouped = await f.api.tabs.create({ windowId: 1, url: "https://ungrouped.example/", active: false });
    await f.api.tabs.update(ungrouped.id, { active: true });
    await f.service.activated(ungrouped.id, 1);
    expect((await f.service.view(1)).activeId).toBe(second);
  });
  it("激活尚未关联的浏览器分组时先建立工作区关联", async () => {
    const f = fixture();
    const groupId = await f.api.tabs.group({ tabIds: 1 });
    await f.api.tabGroups.update(groupId, { title: "浏览器分组", color: "green" });
    await f.service.activated(1, 1);
    const view = await f.service.view(1);
    expect(view.config.workspaces.find((workspace) => workspace.id === view.activeId)?.name).toBe("浏览器分组");
    expect(view.tabs.find((tab) => tab.id === 1)?.workspaceId).toBe(view.activeId);
  });
  it("浏览器顺序同步到工作区，插件排序调用原生组移动", async () => {
    const f = fixture(),
      first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const second = (
      await f.service.execute(
        { type: "WORKSPACE_SAVE", name: "第二", color: "green" },
        1,
      )
    ).activeId;
    const secondTab = f.tabs.find((t) => t.groupId === 11)!;
    f.tabs[0].index = 2;
    secondTab.index = 0;
    await f.service.syncGroups(1, undefined, true);
    expect((await f.service.config()).workspaces.map((w) => w.id)).toEqual([
      second,
      first,
    ]);
    const moves: number[] = [];
    const move = f.api.tabGroups.move;
    f.api.tabGroups.move = async (id, options) => {
      moves.push(id);
      return move(id, options);
    };
    await f.service.execute(
      { type: "WORKSPACE_REORDER", ids: [first, second] },
      1,
    );
    expect(moves).toContain(10);
    expect(f.tabs.find((t) => t.groupId === 10)!.index).toBeLessThan(
      f.tabs.find((t) => t.groupId === 11)!.index,
    );
  });
    it("添加排在前面的普通标签到未打开的末尾工作区时，不会颠覆工作区顺序且激活目标工作区", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const second = (await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "娱乐", color: "purple" },
      1,
    )).activeId;
    // 关闭 second 的分组，使其在当前窗口没有打开的 binding
    await f.service.execute({ type: "WORKSPACE_CLOSE", id: second }, 1);

    // 添加一个在最前面 (index 0) 的未分组标签 tab 2，此时 first 的 tab 1 位于 index 1
    const tab2 = {
      id: 2,
      windowId: 1,
      groupId: -1,
      url: "https://movie.example.com",
      title: "美剧迷",
      active: false,
      pinned: false,
      index: 0,
    };
    f.tabs.unshift(tab2);
    f.tabs.find((t) => t.id === 1)!.index = 1;
    f.tabs.find((t) => t.id === 1)!.active = true;

    // 从侧栏在工作区 second 中点击添加页面 (TAB_ADD)
    const view = await f.service.execute({ type: "TAB_ADD", workspaceId: second, tabId: 2 }, 1);
    expect(view.activeId).toBe(second);
    expect(f.tabs.find((t) => t.id === 2)?.active).toBe(true);

    // 工作区顺序保持 [first, second]，second 不会被错误排到前面
    const config = await f.service.config();
    expect(config.workspaces.map((w) => w.id)).toEqual([first, second]);

    // 浏览器中的分组顺序也被 orderGroups 保证在正确顺序：first 分组在 second 分组前面
    const firstTab = f.tabs.find((t) => t.id === 1)!;
    const secondTab = f.tabs.find((t) => t.id === 2)!;
    expect(firstTab.index).toBeLessThan(secondTab.index);
  });
  it("跨窗口移动组只更新绑定，不新建重复工作区", async () => {
    const f = fixture(),
      id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    await f.api.tabGroups.move(10, { windowId: 2, index: 0 });
    await f.service.syncGroups(1);
    await f.service.syncGroups(2, 10);
    expect((await f.service.config()).workspaces).toHaveLength(1);
    expect(
      (await f.service.view(2)).tabs.find((t) => t.id === 1)?.workspaceId,
    ).toBe(id);
  });
  it("删除活动工作区后回退到可见工作区而不是隐藏工作区", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    const second = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二", color: "green" }, 1)).activeId;
    const third = (await f.service.execute({ type: "WORKSPACE_SAVE", name: "第三", color: "cyan" }, 1)).activeId;
    await f.service.execute({ type: "WORKSPACE_HIDE", id: first }, 1);
    await f.service.execute({ type: "WORKSPACE_ACTIVATE", id: second }, 1);
    const view = await f.service.execute({ type: "WORKSPACE_REMOVE", id: second, closeTabs: false }, 1);
    expect(view.activeId).toBe(third);
  });
  it("隐藏工作区一键关闭标签并隐藏，自动回退可见工作区，且支持取消隐藏与恢复", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    const second = (
      await f.service.execute(
        { type: "WORKSPACE_SAVE", name: "第二工作区", color: "green" },
        1,
      )
    ).activeId;

    await expect(
      f.service.execute({ type: "WORKSPACE_HIDE", id: first }, 1),
    ).resolves.toBeDefined();

    let cfg = await f.service.config();
    expect(cfg.workspaces.find((w) => w.id === first)?.hidden).toBe(true);
    expect(f.tabs.some((t) => t.id === 1)).toBe(false);
    expect((await f.service.view(1)).activeId).toBe(second);
    expect((await f.service.session()).closedGroups[`1:${first}`]).toBeDefined();

    // 其他窗口可能仍把 active 指向刚隐藏的工作区；视图应回退到可见工作区。
    f.session.runtime = {
      ...(f.session.runtime as Record<string, unknown>),
      active: { 1: first },
    };
    expect((await f.service.view(1)).activeId).toBe(second);

    await expect(
      f.service.execute({ type: "WORKSPACE_HIDE", id: second }, 1),
    ).rejects.toThrow("至少保留一个可见工作区");

    await f.service.execute(
      { type: "WORKSPACE_UNHIDE", id: first, restoreAndActivate: false },
      1,
    );
    cfg = await f.service.config();
    expect(cfg.workspaces.find((w) => w.id === first)?.hidden).toBeUndefined();

    await f.service.execute({ type: "WORKSPACE_HIDE", id: first }, 1);
    expect((await f.service.config()).workspaces.find((w) => w.id === first)?.hidden).toBe(true);

    await f.service.execute(
      { type: "WORKSPACE_UNHIDE", id: first, restoreAndActivate: true },
      1,
    );
    cfg = await f.service.config();
    expect(cfg.workspaces.find((w) => w.id === first)?.hidden).toBeUndefined();
    expect((await f.service.view(1)).activeId).toBe(first);
  });
  it("恢复隐藏工作区时仅恢复显示，不自动打开任何收藏或已保存页面", async () => {
    const f = fixture();
    const first = (await f.service.view(1)).activeId;
    await f.service.add(1, first, 1);
    await f.service.execute(
      { type: "WORKSPACE_SAVE", name: "第二工作区", color: "green" },
      1,
    );
    await f.service.execute(
      {
        type: "SHORTCUT_SAVE",
        workspaceId: first,
        name: "示例收藏",
        url: "https://example.com/shortcut",
      },
      1,
    );
    await f.service.execute({ type: "WORKSPACE_HIDE", id: first }, 1);
    expect((await f.service.config()).workspaces.find((w) => w.id === first)?.hidden).toBe(true);
    const tabCountBefore = f.tabs.length;

    await f.service.execute(
      { type: "WORKSPACE_UNHIDE", id: first, restoreAndActivate: false },
      1,
    );
    let cfg = await f.service.config();
    expect(cfg.workspaces.find((w) => w.id === first)?.hidden).toBeUndefined();
    expect(f.tabs.length).toBe(tabCountBefore);
    expect(f.tabs.some((t) => t.url === "https://example.com/shortcut")).toBe(false);

    await f.service.execute({ type: "WORKSPACE_HIDE", id: first }, 1);
    expect((await f.service.config()).workspaces.find((w) => w.id === first)?.hidden).toBe(true);

    await f.service.execute(
      { type: "WORKSPACE_UNHIDE", id: first, restoreAndActivate: true },
      1,
    );
    cfg = await f.service.config();
    expect(cfg.workspaces.find((w) => w.id === first)?.hidden).toBeUndefined();
    expect((await f.service.view(1)).activeId).toBe(first);
    expect(f.tabs.some((t) => t.url === "https://example.com/shortcut")).toBe(false);
    expect(f.tabs.some((t) => t.id === 1)).toBe(false);
  });
  it.each(["tabsFirst", "groupsFirst"] as const)("在浏览器中关闭组内最后一个标签时，不论事件顺序（%s）或设置如何，侧边栏都不残留已关闭标签", async (order) => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.execute({ type: "SETTINGS", settings: { autoGroup: false, clearPagesOnGroupClose: false } }, 1);
    await f.service.add(1, id, 1);
    // 即使已有历史归档残留，在浏览器手动关闭最后一个标签后也应一并清空
    await f.api.storage.local.set({
      savedTabs: [{ id: "stale-1", workspaceId: id, title: "Example", url: "https://example.org/", active: false }],
    });
    await f.service.view(1);
    const group = structuredClone(f.groups.find((item) => item.windowId === 1)!);
    await f.api.tabs.remove(1);
    if (order === "tabsFirst") {
      await f.service.tabClosed(1, 1);
      await f.service.removeGroup(group as chrome.tabGroups.TabGroup);
    } else {
      await f.service.removeGroup(group as chrome.tabGroups.TabGroup);
      await f.service.tabClosed(1, 1);
    }
    const view = await f.service.view(1);
    expect(view.savedTabs).toHaveLength(0);
    expect(view.tabs.filter((t) => t.workspaceId === id)).toHaveLength(0);
  });

  it("设置清空普通页面时，在浏览器中关闭非隐藏分组会清空侧边栏未收藏标签，隐藏分组时才保留", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.execute({ type: "WORKSPACE_SAVE", name: "第二工作区", color: "green" }, 1);
    await f.service.execute({ type: "SETTINGS", settings: { autoGroup: true, clearPagesOnGroupClose: true } }, 1);
    await f.service.add(1, id, 1);
    const extra = await f.api.tabs.create({ windowId: 1, url: "https://extra.example/", active: false });
    await f.service.add(1, id, extra.id);
    const group = structuredClone(f.groups.find((item) => item.windowId === 1)!);
    await f.api.tabs.remove([1, extra.id]);
    await f.service.removeGroup(group as chrome.tabGroups.TabGroup);
    let view = await f.service.view(1);
    expect(view.savedTabs).toEqual([]);

    // 隐藏分组时，不论关闭设置如何，必须完整保留页面到 savedTabs
    const tab2 = await f.api.tabs.create({ windowId: 1, url: "https://hidden.example/", active: false });
    await f.service.add(1, id, tab2.id);
    await f.service.execute({ type: "WORKSPACE_HIDE", id }, 1);
    view = await f.service.view(1);
    expect(view.savedTabs.some((t) => t.workspaceId === id && t.url === "https://hidden.example/")).toBe(true);
  });

  describe("工作区随机颜色分配", () => {
    it("空请求返回空数组，单项请求返回有效颜色", () => {
      expect(allocateRandomColors(0)).toEqual([]);
      const one = pickRandomColor();
      expect(colors.includes(one)).toBe(true);
    });

    it("批量分配时在一轮内互不重复，且避开已有颜色", () => {
      const assigned = allocateRandomColors(5, ["blue"]);
      expect(assigned).toHaveLength(5);
      const unique = new Set(assigned);
      expect(unique.size).toBe(5);
      for (const c of assigned) {
        expect(colors.includes(c)).toBe(true);
      }
      expect(assigned).not.toContain("blue");
    });

    it("当申请数量达到一整轮（9个）时，涵盖全部颜色", () => {
      const assigned = allocateRandomColors(9, []);
      expect(assigned).toHaveLength(9);
      expect(new Set(assigned).size).toBe(9);
      expect(new Set(assigned)).toEqual(new Set(colors));
    });

    it("当申请数量超过一轮时，均匀进入下一轮循环而不会报错", () => {
      const assigned = allocateRandomColors(15, []);
      expect(assigned).toHaveLength(15);
      for (const c of assigned) {
        expect(colors.includes(c)).toBe(true);
      }
      expect(new Set(assigned.slice(0, 9)).size).toBe(9);
      expect(new Set(assigned.slice(9)).size).toBe(6);
    });

    it("支持自定义 rng 实现确定性随机", () => {
      const mockRng = () => 0;
      const assigned = allocateRandomColors(3, [], mockRng);
      expect(assigned).toEqual([colors[0], colors[1], colors[2]]);
    });
  });
});
