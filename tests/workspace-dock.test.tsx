import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { AppInfo, View } from "../packages/contracts/workspace";
import { workspaceRows } from "../apps/extension/src/sidepanel/page-rows";
import { WorkspaceDock } from "../apps/extension/src/sidepanel/WorkspaceDock";

it("Dock 按已保存的交错顺序渲染可聚焦的按钮", () => {
  const workspace = { id: "w", name: "Workspace", color: "blue", createdAt: "", pageOrder: ["shortcut:a", "app:dev", "shortcut:b"] } as const;
  const view: View = {
    config: {
      version: 1,
      workspaces: [{ ...workspace, pageOrder: [...workspace.pageOrder] }],
      shortcuts: [
        { id: "a", workspaceId: "w", name: "First page", url: "https://example.org/" },
        { id: "b", workspaceId: "w", name: "Second page", url: "https://example.net/" },
      ],
      apps: [{ appId: "dev", workspaceId: "w" }],
      settings: { autoGroup: false },
    },
    activeId: "w", windowId: 1, tabs: [], savedTabs: [], iconSources: {}, unboundGroups: [],
  };
  const app: AppInfo = { appId: "dev", displayName: "Dev server", previewUrl: "http://localhost:8000/", status: "stopped", managedByHost: false };
  const rows = workspaceRows(view.tabs, view.config.shortcuts, view.savedTabs, view.config.apps, "w", view.config.workspaces[0].pageOrder);
  const noop = () => {};
  const html = renderToStaticMarkup(<WorkspaceDock workspaceId="w" rows={rows} view={view} apps={[app]} starting={[]} iconRevisions={{}}
    onAction={noop} onStart={noop} onAdd={noop} onMenu={noop} />);
  const labels = [...html.matchAll(/<button[^>]*class="dock-item[^"]*"[^>]*aria-label="([^"]+)"/g)].map((match) => match[1]);
  expect(labels).toEqual(["First page", "Dev server", "Second page"]);
});
