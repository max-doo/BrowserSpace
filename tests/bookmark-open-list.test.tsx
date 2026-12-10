import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { View } from "../packages/contracts/workspace";
import { BookmarkOpenList } from "../apps/extension/src/sidepanel/BookmarkOpenList";
import { sortTabsByRecentlyOpened } from "../packages/contracts/workspace";

const noopMany = async () => undefined;

describe("BookmarkOpenList 收藏已打开的页面", () => {
  const baseView: View = {
    config: {
      version: 1,
      workspaces: [{ id: "ws-1", name: "Dev", color: "blue", createdAt: "", pageOrder: [] }],
      shortcuts: [
        { id: "sc-1", workspaceId: "ws-1", name: "已收藏页", url: "https://example.com/page-1" },
      ],
      apps: [],
      settings: { autoGroup: false },
    },
    activeId: "ws-1",
    windowId: 1,
    tabs: [
      { id: 1, title: "已收藏页面", url: "https://example.com/page-1", active: false, loading: false, pinned: false, groupId: -1 },
      { id: 2, title: "未收藏页面", url: "https://example.com/page-2", active: true, loading: false, pinned: false, groupId: -1 },
      { id: 3, title: "内部页面", url: "chrome://extensions", active: false, loading: false, pinned: false, groupId: -1 },
    ],
    savedTabs: [],
    iconSources: {},
    unboundGroups: [],
  };

  it("过滤非 http/https 标签和当前工作区已收藏的标签", () => {
    const html = renderToStaticMarkup(
      <BookmarkOpenList
        workspaceId="ws-1"
        view={baseView}
        busy={false}
        onSelect={() => {}}
        onSelectMany={noopMany}
      />
    );

    // 渲染未收藏页面；过滤 chrome:// 和已在当前工作区收藏的页面
    expect(html).toContain("未收藏页面");
    expect(html).not.toContain("已收藏页面");
    expect(html).not.toContain("内部页面");
  });

  it("过滤已绑定收藏但 URL 已变的标签（shortcutId 边界）", () => {
    const reboundView: View = {
      ...baseView,
      tabs: [
        { id: 5, title: "绑定过的标签", url: "https://example.com/other", shortcutId: "sc-1", active: false, loading: false, pinned: false, groupId: -1 },
        { id: 6, title: "普通标签", url: "https://example.com/plain", active: false, loading: false, pinned: false, groupId: -1 },
      ],
    };
    const html = renderToStaticMarkup(
      <BookmarkOpenList workspaceId="ws-1" view={reboundView} busy={false} onSelect={() => {}} onSelectMany={noopMany} />
    );
    expect(html).not.toContain("绑定过的标签");
    expect(html).toContain("普通标签");
  });

  it("其他工作区的标签显示归属徽章", () => {
    const otherView: View = {
      ...baseView,
      config: {
        ...baseView.config,
        workspaces: [
          ...baseView.config.workspaces,
          { id: "ws-2", name: "Reading", color: "green", createdAt: "", pageOrder: [] },
        ],
      },
      tabs: [
        { id: 7, title: "别的工作区标签", url: "https://example.com/x", workspaceId: "ws-2", active: false, loading: false, pinned: false, groupId: 3 },
        { id: 8, title: "本工作区标签", url: "https://example.com/y", workspaceId: "ws-1", active: false, loading: false, pinned: false, groupId: 4 },
        { id: 9, title: "未分组标签", url: "https://example.com/z", active: false, loading: false, pinned: false, groupId: -1 },
      ],
    };
    const html = renderToStaticMarkup(
      <BookmarkOpenList workspaceId="ws-1" view={otherView} busy={false} onSelect={() => {}} onSelectMany={noopMany} />
    );
    expect(html).toContain("Reading");
    expect(html).toMatch(/bookmark-open-badge[\s\S]*?Reading/);
    // 本工作区和未分组的行内不显示徽章（badge 紧跟 title 在同一 div 内）
    expect(html).toMatch(/本工作区标签<\/span><\/div>/);
    expect(html).toMatch(/未分组标签<\/span><\/div>/);
  });

  it("没有可收藏标签时显示空状态提示", () => {
    const emptyView: View = {
      ...baseView,
      tabs: [{ id: 4, title: "扩展页面", url: "chrome://settings", active: false, loading: false, pinned: false, groupId: -1 }],
    };
    const html = renderToStaticMarkup(
      <BookmarkOpenList
        workspaceId="ws-1"
        view={emptyView}
        busy={false}
        onSelect={() => {}}
        onSelectMany={noopMany}
      />
    );
    expect(html).toContain("当前没有可收藏的网页。");
  });

  it("超过 5 个标签页时显示搜索输入框", () => {
    const manyTabsView: View = {
      ...baseView,
      tabs: Array.from({ length: 8 }, (_, i) => ({
        id: 10 + i,
        title: `标签 ${i}`,
        url: `https://example.com/${i}`,
        active: false,
        loading: false,
        pinned: false,
        groupId: -1,
      })),
    };
    const html = renderToStaticMarkup(
      <BookmarkOpenList
        workspaceId="ws-1"
        view={manyTabsView}
        busy={false}
        onSelect={() => {}}
        onSelectMany={noopMany}
      />
    );
    expect(html).toContain('type="search"');
    expect(html).toContain("bookmark-open-search");
  });
  it("按照最新打开的顺序显示候选标签（lastAccessed 降序，其次 id 降序）", () => {
    const sortedView: View = {
      ...baseView,
      tabs: [
        { id: 1, title: "最早打开的标签", url: "https://example.com/1", active: false, loading: false, pinned: false, groupId: -1, lastAccessed: 1000 },
        { id: 2, title: "中间打开的标签", url: "https://example.com/2", active: false, loading: false, pinned: false, groupId: -1, lastAccessed: 2000 },
        { id: 3, title: "最新打开的标签", url: "https://example.com/3", active: false, loading: false, pinned: false, groupId: -1, lastAccessed: 3000 },
      ],
    };
    const html = renderToStaticMarkup(
      <BookmarkOpenList
        workspaceId="ws-1"
        view={sortedView}
        busy={false}
        onSelect={() => {}}
        onSelectMany={noopMany}
      />
    );
    const posLatest = html.indexOf("最新打开的标签");
    const posMiddle = html.indexOf("中间打开的标签");
    const posEarliest = html.indexOf("最早打开的标签");
    expect(posLatest).toBeGreaterThan(-1);
    expect(posMiddle).toBeGreaterThan(posLatest);
    expect(posEarliest).toBeGreaterThan(posMiddle);
  });

  it("当未提供 lastAccessed 时，按照 id 降序排序（后创建的在最前面）", () => {
    const idSortedView: View = {
      ...baseView,
      tabs: [
        { id: 10, title: "先创建的标签", url: "https://example.com/10", active: false, loading: false, pinned: false, groupId: -1 },
        { id: 20, title: "后创建的标签", url: "https://example.com/20", active: false, loading: false, pinned: false, groupId: -1 },
      ],
    };
    const html = renderToStaticMarkup(
      <BookmarkOpenList
        workspaceId="ws-1"
        view={idSortedView}
        busy={false}
        onSelect={() => {}}
        onSelectMany={noopMany}
      />
    );
    const posNewer = html.indexOf("后创建的标签");
    const posOlder = html.indexOf("先创建的标签");
    expect(posNewer).toBeLessThan(posOlder);
  });

  it("sortTabsByRecentlyOpened 能够正确按 lastAccessed 与 id 排序", () => {
    const tabs = [
      { id: 1, lastAccessed: 100 },
      { id: 2, lastAccessed: 300 },
      { id: 3, lastAccessed: 200 },
      { id: 4, lastAccessed: 200 },
    ];
    const sorted = sortTabsByRecentlyOpened(tabs);
    expect(sorted.map((t) => t.id)).toEqual([2, 4, 3, 1]);
  });

  it("每个可选标签渲染复选框，底部有批量加入按钮", () => {
    const html = renderToStaticMarkup(
      <BookmarkOpenList
        workspaceId="ws-1"
        view={baseView}
        busy={false}
        onSelect={() => {}}
        onSelectMany={noopMany}
      />
    );
    // 已收藏的被过滤，只剩 1 个可选标签
    const checkboxes = html.match(/type="checkbox"/g) ?? [];
    expect(checkboxes.length).toBe(1);
    expect(html).toContain("加入工作区");
    expect(html).toContain("已选择 0 项");
  });
});
