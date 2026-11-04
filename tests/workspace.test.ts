import { describe, expect, it, vi } from "vitest";
import { WorkspaceService } from "../apps/extension/src/background/workspace-service";
import {
  isAction,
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
        tabs
          .filter((t) => (Array.isArray(ids) ? ids : [ids]).includes(t.id))
          .forEach((t) => (t.groupId = -1));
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
  it("固定页面可在工作区内排序并持久保存", async () => {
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
    await f.service.execute({ type: "SHORTCUT_MOVE", workspaceId: first, id: a.id, targetId: c.id, after: true }, 1);
    let saved = await new WorkspaceService(f.api as unknown as typeof chrome).config();
    expect(saved.shortcuts.filter((s) => s.workspaceId === first).map((s) => s.id)).toEqual([b.id, c.id, a.id]);
    expect(saved.shortcuts.find((s) => s.workspaceId === second)).toEqual(other);
    await f.service.execute({ type: "SHORTCUT_MOVE", workspaceId: first, id: a.id, targetId: b.id, after: false }, 1);
    saved = await f.service.config();
    expect(saved.shortcuts.filter((s) => s.workspaceId === first).map((s) => s.id)).toEqual([a.id, b.id, c.id]);
    await expect(f.service.execute({ type: "SHORTCUT_MOVE", workspaceId: first, id: other.id, targetId: b.id, after: true }, 1)).rejects.toThrow("固定页面不存在或不属于当前工作区");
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
      .rejects.toThrow("已在当前工作区固定");
    view = await f.service.execute({ type: "TAB_REMOVE", tabId: 1, close: true }, 1);
    expect(view.config.shortcuts).toContainEqual(shortcut);
    await expect(f.service.execute({ type: "SHORTCUT_OPEN", id: shortcut.id }, 1)).rejects.toThrow("原浏览器分组未打开");
    view = await f.service.execute({ type: "WORKSPACE_RECREATE", id: workspaceId }, 1);
    const reopened = view.tabs.find((t) => t.workspaceId === workspaceId && t.url === shortcut.url);
    expect(reopened).toBeDefined();
    view = await f.service.execute({ type: "SHORTCUT_REMOVE", id: shortcut.id }, 1);
    expect(view.config.shortcuts).toHaveLength(0);
    expect(view.tabs.some((t) => t.id === reopened!.id)).toBe(true);
  });
  it("固定页面的图标地址随标签更新，并在关闭后保留", async () => {
    const f = fixture();
    const workspaceId = (await f.service.view(1)).activeId;
    await f.service.add(1, workspaceId, 1);
    const tab = f.tabs[0] as typeof f.tabs[number] & { favIconUrl: string };
    tab.favIconUrl = "https://example.org/first.ico";
    let view = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId, name: "示例", url: tab.url }, 1);
    const key = `page:${view.config.shortcuts[0].id}`;
    expect(view.iconSources[key]).toEqual({ pageUrl: tab.url, iconUrl: tab.favIconUrl });
    tab.favIconUrl = "https://example.org/new.ico";
    view = await f.service.view(1);
    expect(view.iconSources[key].iconUrl).toBe(tab.favIconUrl);
    view = await f.service.execute({ type: "TAB_REMOVE", tabId: 1, close: true }, 1);
    expect(view.iconSources[key].iconUrl).toBe("https://example.org/new.ico");
  });
  it("本地应用的图标地址在页面关闭后保留", async () => {
    const f = fixture();
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    const tab = f.tabs.find((item) => item.url === "http://127.0.0.1:5173/")! as typeof f.tabs[number] & { favIconUrl: string };
    tab.favIconUrl = "http://127.0.0.1:5173/favicon.ico";
    let view = await f.service.view(1);
    expect(view.iconSources["app:app-1"].iconUrl).toBe(tab.favIconUrl);
    view = await f.service.execute({ type: "TAB_REMOVE", tabId: tab.id, close: true }, 1);
    expect(view.iconSources["app:app-1"].iconUrl).toBe(tab.favIconUrl);
  });
  it("缓存本地应用图标图片并在更新时替换，页面关闭后仍可读取", async () => {
    const f = fixture();
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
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
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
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
  it("本地应用标签独立于工作区，重复打开时复用并更新变化的地址", async () => {
    const f = fixture();
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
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
  it("停止应用时关闭当前窗口关联页面，保留其他应用和窗口，并允许重新打开", async () => {
    const f = fixture();
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    await f.service.openApp(1, "app-2", "http://127.0.0.1:5175/");
    await f.service.openApp(2, "app-1", "http://127.0.0.1:5173/");
    const tab = (await f.service.view(1)).tabs.find((tab) => tab.appId === "app-1")!;
    await f.service.closeApp(1, "app-1");
    expect(f.tabs.some((item) => item.id === tab.id)).toBe(false);
    expect((await f.service.view(1)).tabs.some((tab) => tab.appId === "app-2")).toBe(true);
    expect((await f.service.view(2)).tabs.some((tab) => tab.appId === "app-1")).toBe(true);
    await f.service.closeApp(1, "app-1");
    await f.service.openApp(1, "app-1", "http://127.0.0.1:5173/");
    const reopened = (await f.service.view(1)).tabs.find((tab) => tab.appId === "app-1")!;
    expect(reopened.id).not.toBe(tab.id);
    await f.api.tabs.remove(reopened.id);
    await f.service.closeApp(1, "app-1");
    expect(await f.service.isAppTab(1, reopened.id)).toBe(false);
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
describe("关闭分组后的安全恢复", () => {
  it.each([false, true])("侧栏点击恢复浏览器最近关闭的整组，重复点击不新增分组，闲置固定入口仅唤醒组：%s", async (clickIdle) => {
    vi.useFakeTimers();
    try {
      const f = fixture(), id = (await f.service.view(1)).activeId;
      await f.service.add(1, id, 1);
      const second = await f.api.tabs.create({ windowId: 1, url: "https://second.example/", active: false });
      await f.service.add(1, id, second.id);
      await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: "https://example.org/" }, 1);
      const before = await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "闲置", url: "https://idle.example/" }, 1);
      const native = structuredClone(f.groups.find((group) => group.windowId === 1)!);
      const closedTabs = structuredClone(f.tabs.filter((tab) => tab.groupId === native.id));
      const closedAt = Date.now();
      await f.api.tabs.remove(closedTabs.map((tab) => tab.id));
      // 侧栏刷新可能先清理绑定，关闭事件仍须从快照记住原组。
      await f.service.view(1);
      await f.service.removeGroup(native as chrome.tabGroups.TabGroup, closedAt);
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
      const pending = f.service.execute(action, 1);
      await vi.advanceTimersByTimeAsync(3500);
      const restored = await pending;
      expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.url)).toEqual(closedTabs.map((tab) => tab.url));
      expect(restored.config.shortcuts).toHaveLength(2);
      if (!clickIdle) await f.service.execute(action, 1);
      expect(restore).toHaveBeenCalledExactlyOnceWith();
      expect(create).not.toHaveBeenCalled();
      expect(group.mock.calls.every(([options]) => options.groupId === 42)).toBe(true);
      expect(f.groups.filter((item) => item.windowId === 1)).toHaveLength(1);
      expect((await f.service.session()).bindings).toContainEqual({ workspaceId: id, windowId: 1, groupId: 42 });
    } finally { vi.useRealTimers(); }
  });

  it("浏览器关闭原组后反复点击不创建分组，手动重新打开后复用原组", async () => {
    const f = fixture(), id = (await f.service.view(1)).activeId;
    await f.service.add(1, id, 1);
    const config = (await f.service.execute({ type: "SHORTCUT_SAVE", workspaceId: id, name: "固定", url: "https://example.org/" }, 1)).config;
    await f.api.tabs.remove(1);
    const create = vi.spyOn(f.api.tabs, "create"), group = vi.spyOn(f.api.tabs, "group");
    for (let i = 0; i < 3; i++)
      await expect(f.service.execute({ type: "SHORTCUT_OPEN", id: config.shortcuts[0].id }, 1)).rejects.toThrow("原浏览器分组未打开");
    await expect(f.service.execute({ type: "WORKSPACE_RESTORE", id }, 1)).rejects.toThrow("原浏览器分组未打开");
    expect(create).not.toHaveBeenCalled();
    expect(group).not.toHaveBeenCalled();
    const nativeTab = await f.api.tabs.create({ windowId: 1, url: "https://example.org/", active: false });
    const nativeGroup = await f.api.tabs.group({ tabIds: nativeTab.id });
    await f.api.tabGroups.update(nativeGroup, { title: config.workspaces[0].name, color: config.workspaces[0].color });
    const restored = await f.service.execute({ type: "SHORTCUT_OPEN", id: config.shortcuts[0].id }, 1);
    expect(restored.tabs.filter((tab) => tab.workspaceId === id).map((tab) => tab.groupId)).toEqual([nativeGroup]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(f.groups.filter((item) => item.windowId === 1)).toHaveLength(1);
  });

  it("侧栏关闭后点击未固定页面恢复全部页面，重复操作不增组或打开闲置固定页", async () => {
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
    expect(restored.tabs).toHaveLength(23);
    expect(restored.tabs.some((tab) => tab.url === "https://idle.example/")).toBe(false);
    expect(restored.savedTabs).toEqual([]);
    const repeated = await f.service.execute({ type: "WORKSPACE_RECREATE", id }, 1);
    expect(repeated.tabs.map((tab) => tab.id)).toEqual(restored.tabs.map((tab) => tab.id));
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
    expect(isAction({ type: "VIEW", command: "cmd.exe" })).toBe(false);
    expect(
      isAction({ type: "NATIVE", method: "RUN_COMMAND", appId: "test" }),
    ).toBe(false);
    expect(isAction({ type: "TAB_ADD", workspaceId: "x", tabId: -1 })).toBe(
      false,
    );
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
});
