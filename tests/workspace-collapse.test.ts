import { describe, expect, it } from "vitest";
import type { View } from "../packages/contracts/workspace";
import {
  computeSmartCollapse,
  expandActiveWorkspace,
  toggleWorkspaceCollapse,
} from "../apps/extension/src/sidepanel/workspace-collapse";

function createMockView(overrides?: Partial<View>): View {
  return {
    config: {
      version: 1,
      workspaces: [
        { id: "ws-1", name: "Dev", color: "blue", createdAt: "", pageOrder: [] },
        { id: "ws-2", name: "Design", color: "pink", createdAt: "", pageOrder: [] },
        { id: "ws-3", name: "Docs", color: "green", createdAt: "", pageOrder: [] },
      ],
      shortcuts: [],
      apps: [],
      settings: { autoGroup: false },
    },
    activeId: "ws-1",
    windowId: 1,
    tabs: [],
    savedTabs: [],
    iconSources: {},
    unboundGroups: [],
    ...overrides,
  };
}

describe("workspace-collapse (工作区折叠调度)", () => {
  describe("computeSmartCollapse 智能折叠计算", () => {
    it("包含打开标签的工作区默认保持展开，未打开的工作区默认折叠", () => {
      const view = createMockView({
        tabs: [
          { id: 1, title: "Tab 1", url: "https://a.com", active: true, loading: false, pinned: false, groupId: 1, workspaceId: "ws-1" },
          { id: 2, title: "Tab 2", url: "https://b.com", active: false, loading: false, pinned: false, groupId: 2, workspaceId: "ws-2" },
        ],
      });

      const { collapsedWorkspaces, appsCollapsed } = computeSmartCollapse(view);

      // ws-1 和 ws-2 有打开的标签，应该默认展开；ws-3 没有打开标签，应该默认折叠
      expect(collapsedWorkspaces).toEqual(["ws-3"]);
      expect(appsCollapsed).toBe(true);
    });

    it("全局 0 标签时，当前激活的工作区默认保持展开，其余工作区折叠（冷启动兜底）", () => {
      const view = createMockView({
        activeId: "ws-2",
        tabs: [],
      });

      const { collapsedWorkspaces, appsCollapsed } = computeSmartCollapse(view);

      // ws-2 是当前激活工作区，保持展开；ws-1 和 ws-3 应该折叠
      expect(collapsedWorkspaces).toEqual(["ws-1", "ws-3"]);
      expect(appsCollapsed).toBe(true);
    });

    it("有本地应用运行时，应用分组默认展开", () => {
      const view = createMockView({
        tabs: [
          { id: 10, title: "App Tab", url: "http://localhost:3000", active: false, loading: false, pinned: false, groupId: 1, appId: "my-app" },
        ],
      });

      const { appsCollapsed } = computeSmartCollapse(view);
      expect(appsCollapsed).toBe(false);
    });

    it("已隐藏的工作区不进入折叠列表", () => {
      const view = createMockView({
        config: {
          version: 1,
          workspaces: [
            { id: "ws-1", name: "Dev", color: "blue", createdAt: "", pageOrder: [] },
            { id: "ws-2", name: "Hidden", color: "grey", createdAt: "", pageOrder: [], hidden: true },
            { id: "ws-3", name: "Docs", color: "green", createdAt: "", pageOrder: [] },
          ],
          shortcuts: [],
          apps: [],
          settings: { autoGroup: false },
        },
        tabs: [
          { id: 1, title: "Tab 1", url: "https://a.com", active: true, loading: false, pinned: false, groupId: 1, workspaceId: "ws-1" },
        ],
      });

      const { collapsedWorkspaces } = computeSmartCollapse(view);
      // ws-2 是 hidden，不应在折叠列表中；只有未打开的 ws-3 在折叠列表中
      expect(collapsedWorkspaces).toEqual(["ws-3"]);
    });
  });

  describe("toggleWorkspaceCollapse 手动展开与折叠", () => {
    it("支持手动展开多个工作区且彼此互不影响", () => {
      // 初始状态：ws-2 和 ws-3 处于折叠状态
      let collapsed = ["ws-2", "ws-3"];

      // 手动点击展开 ws-2
      collapsed = toggleWorkspaceCollapse(collapsed, "ws-2");
      expect(collapsed).toEqual(["ws-3"]);
      // 此时 ws-1 和 ws-2 均处于展开状态（不包含在 collapsed 中）
      expect(collapsed.includes("ws-1")).toBe(false);
      expect(collapsed.includes("ws-2")).toBe(false);

      // 再次手动点击展开 ws-3
      collapsed = toggleWorkspaceCollapse(collapsed, "ws-3");
      expect(collapsed).toEqual([]);
      // 此时所有三个工作区均处于展开状态
      expect(collapsed.includes("ws-1")).toBe(false);
      expect(collapsed.includes("ws-2")).toBe(false);
      expect(collapsed.includes("ws-3")).toBe(false);
    });

    it("手动折叠特定工作区时不影响其他已展开工作区", () => {
      // 初始所有工作区均已展开
      let collapsed: string[] = [];

      // 折叠 ws-1
      collapsed = toggleWorkspaceCollapse(collapsed, "ws-1");
      expect(collapsed).toEqual(["ws-1"]);
      // ws-2 和 ws-3 依然保持展开
      expect(collapsed.includes("ws-2")).toBe(false);
      expect(collapsed.includes("ws-3")).toBe(false);
    });
  });

  describe("expandActiveWorkspace 激活工作区调度", () => {
    it("切换激活工作区时确保目标工作区展开，且不收起用户已手动展开的其他工作区", () => {
      // 用户手动将 ws-2 展开了，只有 ws-3 处于折叠状态
      const collapsed = ["ws-3"];

      // 激活 ws-1
      const result1 = expandActiveWorkspace(collapsed, "ws-1");
      // ws-1 原本就展开，ws-2 依然保持展开，ws-3 依然保持折叠
      expect(result1).toEqual(["ws-3"]);

      // 若激活此前处于折叠状态的 ws-3
      const result2 = expandActiveWorkspace(collapsed, "ws-3");
      // ws-3 展开（从 collapsed 移除），ws-1 和 ws-2 保持展开
      expect(result2).toEqual([]);
    });
  });
});
