import {
  isAction,
  type Action,
  type AppInfo,
} from "../../../../packages/contracts/workspace";
import { WorkspaceService } from "./workspace-service";
import { native } from "../infra/native";
import { resolveLanguage } from "../i18n";

const service = new WorkspaceService(chrome);
let queue: Promise<unknown> = Promise.resolve();
const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
};
const changed = () => {
  void chrome.runtime.sendMessage({ type: "CHANGED" }).catch(() => undefined);
};
function configurePanel() {
  void chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(console.error);
}
chrome.runtime.onInstalled.addListener(() => {
  configurePanel();
  void refreshMenus();
});
chrome.runtime.onStartup.addListener(() => {
  configurePanel();
  void enqueue(() => service.invalidateGroupIds()).catch(console.error);
});
configurePanel();

chrome.runtime.onMessage.addListener((message: unknown, sender, respond) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.url !== chrome.runtime.getURL("sidepanel.html") ||
    sender.tab
  ) {
    respond({
      ok: false,
      error: { code: "PERMISSION_DENIED", message: "仅允许扩展侧栏操作" },
    });
    return false;
  }
  const envelope = message as { action?: unknown; windowId?: unknown };
  if (
    !envelope ||
    !isAction(envelope.action) ||
    !Number.isInteger(envelope.windowId) ||
    Number(envelope.windowId) < 0
  ) {
    respond({
      ok: false,
      error: { code: "INVALID_REQUEST", message: "请求无效，请重新打开侧栏" },
    });
    return false;
  }
  const action = envelope.action,
    windowId = Number(envelope.windowId);
  const run = async () => {
    if (action.type === "NATIVE") {
      if (action.method === "APP_CHECK_PORTS") {
        return native<number[]>(action.method, { ports: action.ports });
      }
      // 指定工作区时必须已关联；不指定则只启动并打开独立页面，绝不隐式新增关联。
      const requireLinked = async (
        read: () => Promise<{ apps: { appId: string; workspaceId: string }[] }>,
      ) => {
        if (!action.workspaceId) return;
        const config = await read();
        if (
          !config.apps.some(
            (a) =>
              a.workspaceId === action.workspaceId && a.appId === action.appId,
          )
        )
          throw new Error("请先将应用添加到工作区");
      };
      if (action.method === "APP_START") {
        await requireLinked(() => enqueue(() => service.config()));
      }
      const result = await native<AppInfo>(
        action.method,
        action.method === "APP_REGISTER"
          ? { config: action.config }
          : { appId: action.appId },
      );
      if (action.method === "APP_START") {
        if (result.status !== "ready" || result.appId !== action.appId)
          throw new Error("应用尚未就绪");
        await requireLinked(() => service.config());
        await enqueue(() =>
          service.openApp(windowId, action.appId!, result.previewUrl, action.openInWorkspace ? action.workspaceId : undefined),
        );
      } else if (action.method === "APP_STOP") {
        await enqueue(() => service.closeApp(action.appId!));
      } else if (action.method === "APP_UNREGISTER") {
        await enqueue(() => service.unlinkApp(action.appId!));
      }
      changed();
      return result;
    }
    const result = await enqueue(() => service.execute(action, windowId));
    if (action.type === "VIEW") {
      for (const tab of result.tabs) {
        if (tab.appId && tab.favicon && !result.iconSources[`app:${tab.appId}`]?.image)
          captureAppIcon(tab.id);
      }
    }
    if (
      [
        "WORKSPACE_SAVE",
        "WORKSPACE_REMOVE",
        "WORKSPACE_REORDER",
        "GROUP_IMPORT",
        "BOOKMARK_WORKSPACES_RESTORE",
        "IMPORT",
        "SETTINGS",
      ].includes(action.type)
    )
      void refreshMenus();
    if (action.type !== "VIEW") changed();
    return result;
  };
  void run().then(
    (data) => respond({ ok: true, data }),
    (error) =>
      respond({
        ok: false,
        error: {
          code: "ACTION_FAILED",
          message: error instanceof Error ? error.message : "操作失败",
        },
      }),
  );
  return true;
});

// Bookmark events are serialized with sidebar actions, including events caused by this extension.
let importingBookmarks = false;
const syncBookmarks = () => {
  if (importingBookmarks) return;
  void enqueue(() => service.reconcileBookmarks()).then(changed).catch(console.error);
};
chrome.bookmarks.onCreated.addListener(syncBookmarks);
chrome.bookmarks.onChanged.addListener((id, changeInfo) => {
  if (importingBookmarks) return;
  void enqueue(async () => {
    if (changeInfo.title !== undefined) await service.syncBookmarkFolderName(id);
    await service.reconcileBookmarks();
  }).then(changed).catch(console.error);
});
chrome.bookmarks.onMoved.addListener(syncBookmarks);
chrome.bookmarks.onRemoved.addListener(syncBookmarks);
chrome.bookmarks.onImportBegan.addListener(() => { importingBookmarks = true; });
chrome.bookmarks.onImportEnded.addListener(() => { importingBookmarks = false; syncBookmarks(); });

// 顶层注册；Worker 重启后重新查询 Chrome 和 session，不依赖常驻缓存。
const listen = () => changed();
const closingWindows = new Set<number>();
function captureAppIcon(tabId: number) {
  void enqueue(() => service.cacheLocalAppIcon(tabId))
    .then((updated) => { if (updated) changed(); })
    .catch(() => undefined);
}
chrome.tabs?.onUpdated?.addListener((tabId, info) => {
  listen();
  if (info.favIconUrl !== undefined || info.status === "complete") captureAppIcon(tabId);
});
chrome.tabs?.onRemoved?.addListener((tabId, info) => {
  if (info.isWindowClosing) {
    closingWindows.add(info.windowId);
    listen();
    return;
  }
  void enqueue(() => service.tabClosed(tabId, info.windowId)).then(listen).catch(listen);
});
chrome.tabs?.onMoved?.addListener(listen);
chrome.tabs?.onAttached?.addListener(listen);
chrome.tabs?.onDetached?.addListener(listen);
const syncGroup = (
  group: chrome.tabGroups.TabGroup,
  discover = false,
  order = false,
) => {
  void enqueue(async () => {
    await service.reconcileGroups(group.windowId);
    return service.syncGroups(
      group.windowId,
      discover ? group.id : undefined,
      order,
      group.id,
    );
  })
    .then((modified) => {
      changed();
      if (modified) void refreshMenus();
    })
    .catch(console.error);
};
chrome.tabGroups?.onCreated?.addListener((group) =>
  syncGroup(group, true, false),
);
chrome.tabGroups?.onUpdated?.addListener((group) => syncGroup(group));
chrome.tabGroups?.onMoved?.addListener((group) =>
  syncGroup(group, false, true),
);
chrome.tabGroups?.onRemoved?.addListener((group) => {
  const closedAt = Date.now();
  void enqueue(() => closingWindows.has(group.windowId) ? Promise.resolve(false) : service.removeGroup(group, closedAt))
    .then(changed)
    .catch(console.error);
});
chrome.windows?.onRemoved?.addListener((windowId) => {
  void enqueue(async () => { closingWindows.delete(windowId); });
  listen();
});
chrome.tabs?.onActivated?.addListener((info) => {
  void enqueue(() => service.activated(info.tabId, info.windowId))
    .then(changed)
    .catch(() => undefined);
});
chrome.tabs?.onCreated?.addListener((tab) => {
  void enqueue(async () => {
    const config = await service.config();
    if (
      config.settings.autoGroup &&
      tab.id !== undefined &&
      !tab.pinned &&
      !(await service.isAppTab(tab.windowId, tab.id)) &&
      !tab.url?.startsWith("chrome-extension:")
    ) {
      const current = await chrome.tabs.get(tab.id);
      if (current.groupId === -1)
        await service.add(
          tab.windowId,
          await service.active(tab.windowId),
          tab.id,
        );
    }
  })
    .then(changed)
    .catch(() => undefined);
});

async function refreshMenus() {
  if (!chrome.contextMenus) return;
  await enqueue(async () => {
    const config = await service.config();
    const lang = resolveLanguage(config.settings.language);
    await chrome.contextMenus.removeAll();
    chrome.contextMenus.create({
      id: "workspace",
      title: lang === "zh" ? "移入工作区" : "Move to workspace",
      contexts: ["page"],
    });
    for (const w of config.workspaces)
      chrome.contextMenus.create({
        id: `workspace:${w.id}`,
        parentId: "workspace",
        title: w.name,
        contexts: ["page"],
      });
  });
}
chrome.contextMenus?.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId);
  if (!id.startsWith("workspace:") || tab?.id === undefined) return;
  void enqueue(() => service.add(tab.windowId, id.slice(10), tab.id!))
    .then(changed)
    .catch(console.error);
});
chrome.commands?.onCommand.addListener((command) => {
  void enqueue(async () => {
    const window = await chrome.windows.getLastFocused({
      windowTypes: ["normal"],
    });
    if (window.id === undefined) return;
    const view = await service.view(window.id),
      index = view.config.workspaces.findIndex((w) => w.id === view.activeId),
      delta = command === "next-workspace" ? 1 : -1;
    await service.activate(
      window.id,
      view.config.workspaces[
        (index + delta + view.config.workspaces.length) %
          view.config.workspaces.length
      ].id,
    );
  })
    .then(changed)
    .catch(console.error);
});

export type BackgroundAction = Action;
