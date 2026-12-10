import { pageKey, parsePageKey, sanitizePageOrder } from "./page-order";

export const colors = [
  "blue",
  "green",
  "orange",
  "purple",
  "pink",
  "cyan",
  "red",
  "yellow",
  "grey",
] as const;
export type Color = (typeof colors)[number];

export function allocateRandomColors(
  count: number,
  existingColors: Color[] = [],
  rng: () => number = Math.random,
): Color[] {
  const counts = new Map<Color, number>(colors.map((c) => [c, 0]));
  for (const c of existingColors) {
    if (counts.has(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
  }

  const result: Color[] = [];
  for (let i = 0; i < count; i++) {
    let minCount = Infinity;
    for (const c of colors) {
      const cnt = counts.get(c) ?? 0;
      if (cnt < minCount) minCount = cnt;
    }

    const candidates = colors.filter((c) => (counts.get(c) ?? 0) === minCount);
    const chosenIndex = Math.floor(rng() * candidates.length);
    const chosen = candidates[chosenIndex];

    result.push(chosen);
    counts.set(chosen, (counts.get(chosen) ?? 0) + 1);
  }

  return result;
}

export function pickRandomColor(
  existingColors: Color[] = [],
  rng: () => number = Math.random,
): Color {
  return allocateRandomColors(1, existingColors, rng)[0];
}
export type Workspace = {
  id: string;
  name: string;
  color: Color;
  createdAt: string;
  hidden?: boolean;
  /** 固定页与应用关联的显式展示顺序；缺失时按两个数组的默认顺序。 */
  pageOrder?: string[];
};
export type Shortcut = {
  id: string;
  workspaceId: string;
  name: string;
  url: string;
};
export type AppLink = {
  appId: string;
  workspaceId: string;
};
export type Language = "auto" | "zh" | "en";
export type Settings = {
  autoGroup: boolean;
  closeGroupTabs?: boolean;
  clearPagesOnGroupClose?: boolean;
  language?: Language;
};
export type Config = {
  version: 1;
  workspaces: Workspace[];
  shortcuts: Shortcut[];
  apps: AppLink[];
  settings: Settings;
};
export type Tab = {
  id: number;
  title: string;
  url: string;
  favicon?: string;
  active: boolean;
  loading: boolean;
  pinned: boolean;
  workspaceId?: string;
  groupId: number;
  appId?: string;
  /** 当前浏览器会话中与此标签关联的固定入口。 */
  shortcutId?: string;
  /** 标签页最近访问或打开的时间戳（毫秒）。 */
  lastAccessed?: number;
};

/**
 * 按照最新打开/访问的顺序排序标签页（降序：最新打开排在最前面）。
 * 优先按 lastAccessed 降序；若时间相同或未提供，则按 id 降序（后创建的 id 更大）。
 */
export function sortTabsByRecentlyOpened<T extends { id: number; lastAccessed?: number }>(
  tabs: T[],
): T[] {
  return [...tabs].sort((a, b) => {
    const timeA = a.lastAccessed ?? 0;
    const timeB = b.lastAccessed ?? 0;
    if (timeA !== timeB) {
      return timeB - timeA;
    }
    return b.id - a.id;
  });
}
export type SavedTab = {
  /** 按网址重建的待打开实例，不与同网址的已打开页面合并。 */
  restoreAsNewGroup?: boolean;
  shortcutId?: string;
  shortcutUrl?: string;
  id: string;
  workspaceId: string;
  title: string;
  url: string;
  favicon?: string;
  active: boolean;
};
export type View = {
  config: Config;
  activeId: string;
  windowId: number;
  tabs: Tab[];
  savedTabs: SavedTab[];
  iconSources: Record<string, { pageUrl: string; iconUrl: string; image?: string }>;
  unboundGroups: { id: number; title: string; color: Color; tabCount: number }[];
};
export type AppConfig = {
  appId: string;
  displayName: string;
  workingDirectory: string;
  executable: string;
  arguments: string[];
  previewUrl: string;
  healthUrl: string;
  startupTimeoutMs: number;
  environment?: Record<string, string>;
  approvedByUser: boolean;
};
export type AppInfo = {
  appId: string;
  displayName: string;
  previewUrl: string;
  status: "stopped" | "starting" | "ready" | "failed" | "port_conflict";
  managedByHost: boolean;
  error?: string;
};
export type Action =
  | { type: "VIEW" }
  | { type: "BOOKMARK_FOLDER_RESTORE"; workspaceId: string }
  | { type: "BOOKMARK_WORKSPACES_RESTORE"; ids: string[] }
  | { type: "BOOKMARK_IMPORT"; workspaceId: string; ids: string[] }
  | { type: "WORKSPACE_SAVE"; id?: string; name: string; color: Color }
  | { type: "WORKSPACE_CLOSE"; id: string }
  | { type: "WORKSPACE_HIDE"; id: string }
  | { type: "WORKSPACE_UNHIDE"; id: string; restoreAndActivate?: boolean }
  | { type: "WORKSPACE_RECREATE"; id: string }
  | { type: "WORKSPACE_RESUME"; id: string; savedTabId?: string }
  | { type: "WORKSPACE_REMOVE"; id: string; closeTabs: boolean; deleteBookmarks?: boolean }
  | { type: "WORKSPACE_ACTIVATE"; id: string }
  | { type: "WORKSPACE_REORDER"; ids: string[] }
  | { type: "TAB_ADD"; workspaceId: string; tabId?: number; activate?: boolean }
  | { type: "TAB_CREATE_BLANK"; workspaceId: string }
  | { type: "TAB_MOVE_WORKSPACE"; workspaceId: string; sourceWorkspaceId: string; tabId: number }
  | { type: "TAB_FOCUS"; tabId: number }
  | { type: "TAB_REMOVE"; tabId: number; close: boolean }
  | { type: "SAVED_TAB_REMOVE"; workspaceId: string; id: string }
  | { type: "TAB_MOVE"; tabId: number; index: number }
  | { type: "GROUP_ADOPT"; workspaceId: string; groupId: number }
  | { type: "GROUP_IMPORT"; groupId: number }
  | {
      type: "SHORTCUT_SAVE";
      workspaceId: string;
      name: string;
      url: string;
      id?: string;
      tabId?: number;
    }
  | { type: "PAGE_MOVE"; workspaceId: string; source: string; target: string; after: boolean }
  | { type: "SHORTCUT_MOVE_WORKSPACE"; id: string; sourceWorkspaceId: string; workspaceId: string }
  | { type: "SHORTCUT_REMOVE"; id: string }
  | { type: "SHORTCUT_OPEN"; id: string }
  | { type: "WORKSPACE_RESTORE"; id: string }
  | { type: "SETTINGS"; settings: Settings }
  | { type: "IMPORT"; config: Config }
  | { type: "APP_LINK"; appId: string; workspaceId: string; remove?: boolean }
  | { type: "NATIVE"; method: "APP_CHECK_PORTS"; ports: number[] }
  | {
      type: "NATIVE";
      method:
        | "PICK_DIRECTORY"
        | "APP_LIST"
        | "APP_STATUS"
        | "APP_START"
        | "APP_STOP"
        | "APP_LOGS"
        | "APP_CONFIG"
        | "APP_REGISTER"
        | "APP_UNREGISTER";
      appId?: string;
      config?: AppConfig;
      workspaceId?: string;
      openInWorkspace?: boolean;
    };

export function validUrl(raw: string): string {
  const url = new URL(raw);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("请输入 HTTP 或 HTTPS 地址");
  return url.href;
}
export function validateConfig(value: unknown): Config {
  if (!value || typeof value !== "object") throw new Error("配置文件格式错误");
  const c = value as Config;
  if (
    c.version !== 1 ||
    !Array.isArray(c.workspaces) ||
    !c.workspaces.length ||
    c.workspaces.length > 100 ||
    !Array.isArray(c.shortcuts) ||
    c.shortcuts.length > 2000 ||
    !Array.isArray(c.apps) ||
    c.apps.length > 500
  )
    throw new Error("配置文件格式错误");
  const ids = new Set<string>();
  const workspaces: Workspace[] = c.workspaces.map((w) => {
    if (
      typeof w.id !== "string" ||
      !w.id ||
      w.id.length > 100 ||
      ids.has(w.id) ||
      typeof w.name !== "string" ||
      !w.name.trim() ||
      w.name.length > 60 ||
      !colors.includes(w.color)
    )
      throw new Error("工作区配置无效");
    ids.add(w.id);
    return {
      id: w.id,
      name: w.name.trim(),
      color: w.color,
      createdAt:
        typeof w.createdAt === "string"
          ? w.createdAt
          : new Date().toISOString(),
      ...(w.hidden ? { hidden: true } : {}),
    };
  });
  const shortcutIds = new Set<string>();
  const shortcuts = c.shortcuts.map((s) => {
    if (
      typeof s.id !== "string" ||
      !s.id ||
      shortcutIds.has(s.id) ||
      !ids.has(s.workspaceId) ||
      typeof s.name !== "string" ||
      !s.name.trim() ||
      s.name.length > 200 ||
      typeof s.url !== "string"
    )
      throw new Error("页面配置无效");
    shortcutIds.add(s.id);
    return {
      id: s.id,
      workspaceId: s.workspaceId,
      name: s.name.trim(),
      url: validUrl(s.url),
    };
  });
  const appKeys = new Set<string>();
  const apps = c.apps.map((a) => {
    const key = `${a.workspaceId}:${a.appId}`;
    if (
      !ids.has(a.workspaceId) ||
      typeof a.appId !== "string" ||
      !/^[\w-]{1,80}$/.test(a.appId) ||
      appKeys.has(key)
    )
      throw new Error("应用配置无效");
    appKeys.add(key);
    return { appId: a.appId, workspaceId: a.workspaceId };
  });
  const allowedKeys = new Map<string, Set<string>>(
    workspaces.map((workspace) => [workspace.id, new Set<string>()]),
  );
  for (const shortcut of shortcuts)
    allowedKeys.get(shortcut.workspaceId)?.add(pageKey("shortcut", shortcut.id));
  for (const link of apps)
    allowedKeys.get(link.workspaceId)?.add(pageKey("app", link.appId));
  workspaces.forEach((workspace, index) => {
    const allowed = allowedKeys.get(workspace.id);
    if (!allowed) return;
    // 每个工作区最多 2000 个固定页 + 500 个应用；超出的导入数据直接截断。
    const pageOrder = sanitizePageOrder(c.workspaces[index].pageOrder, allowed).slice(0, 2500);
    if (pageOrder.length) workspace.pageOrder = pageOrder;
  });
  return {
    version: 1,
    workspaces,
    shortcuts,
    apps,
    settings: {
      autoGroup: c.settings?.autoGroup === true,
      ...(typeof c.settings?.clearPagesOnGroupClose === "boolean"
        ? { clearPagesOnGroupClose: c.settings.clearPagesOnGroupClose }
        : {}),
      ...(typeof c.settings?.closeGroupTabs === "boolean"
        ? { closeGroupTabs: c.settings.closeGroupTabs }
        : {}),
      ...(c.settings?.language === "zh" || c.settings?.language === "en" || c.settings?.language === "auto"
        ? { language: c.settings.language }
        : {}),
    },
  };
}

// 消息逐动作验证，未知字段和命令不会被转发为系统操作。
export function isAction(input: unknown): input is Action {
  if (!input || typeof input !== "object") return false;
  const a = input as Record<string, unknown>;
  const str = (k: string, optional = false) =>
    (optional && a[k] === undefined) ||
    (typeof a[k] === "string" && (a[k] as string).length <= 8192);
  const int = (k: string, optional = false) =>
    (optional && a[k] === undefined) ||
    (Number.isInteger(a[k]) && Number(a[k]) >= 0);
  const keys: Record<string, string[]> = {
    VIEW: [],
    BOOKMARK_FOLDER_RESTORE: ["workspaceId"],
    BOOKMARK_WORKSPACES_RESTORE: ["ids"],
    BOOKMARK_IMPORT: ["workspaceId", "ids"],
    WORKSPACE_SAVE: ["id", "name", "color"],
    WORKSPACE_CLOSE: ["id"],
    WORKSPACE_HIDE: ["id"],
    WORKSPACE_UNHIDE: ["id", "restoreAndActivate"],
    WORKSPACE_RECREATE: ["id"],
    WORKSPACE_RESUME: ["id", "savedTabId"],
    WORKSPACE_REMOVE: ["id", "closeTabs", "deleteBookmarks"],
    WORKSPACE_ACTIVATE: ["id"],
    WORKSPACE_REORDER: ["ids"],
    TAB_ADD: ["workspaceId", "tabId", "activate"],
    TAB_CREATE_BLANK: ["workspaceId"],
    TAB_MOVE_WORKSPACE: ["workspaceId", "sourceWorkspaceId", "tabId"],
    TAB_FOCUS: ["tabId"],
    TAB_REMOVE: ["tabId", "close"],
    SAVED_TAB_REMOVE: ["workspaceId", "id"],
    TAB_MOVE: ["tabId", "index"],
    GROUP_ADOPT: ["workspaceId", "groupId"],
    GROUP_IMPORT: ["groupId"],
    SHORTCUT_SAVE: ["id", "workspaceId", "name", "url", "tabId"],
    PAGE_MOVE: ["workspaceId", "source", "target", "after"],
    SHORTCUT_MOVE_WORKSPACE: ["id", "sourceWorkspaceId", "workspaceId"],
    SHORTCUT_REMOVE: ["id"],
    SHORTCUT_OPEN: ["id"],
    WORKSPACE_RESTORE: ["id"],
    SETTINGS: ["settings"],
    IMPORT: ["config"],
    APP_LINK: ["appId", "workspaceId", "remove"],
    NATIVE: ["method", "appId", "config", "workspaceId", "ports", "openInWorkspace"],
  };
  if (
    typeof a.type !== "string" ||
    !Object.hasOwn(keys, a.type) ||
    Object.keys(a).some(
      (k) => k !== "type" && !keys[a.type as string].includes(k),
    )
  )
    return false;
  switch (a.type) {
    case "VIEW":
      return true;
    case "BOOKMARK_WORKSPACES_RESTORE":
      return Array.isArray(a.ids) && a.ids.length > 0 && a.ids.length <= 100 && a.ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 100);
    case "BOOKMARK_FOLDER_RESTORE":
      return str("workspaceId");
    case "BOOKMARK_IMPORT":
      return str("workspaceId") && Array.isArray(a.ids) && a.ids.length > 0 && a.ids.length <= 2000 && a.ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 100);
    case "WORKSPACE_SAVE":
      return (
        str("id", true) && str("name") && colors.includes(a.color as Color)
      );
    case "WORKSPACE_REMOVE":
      return (
        str("id") &&
        typeof a.closeTabs === "boolean" &&
        (a.deleteBookmarks === undefined || typeof a.deleteBookmarks === "boolean")
      );
    case "WORKSPACE_CLOSE":
      return str("id");
    case "WORKSPACE_ACTIVATE":
    case "WORKSPACE_HIDE":
    case "WORKSPACE_RECREATE":
    case "SHORTCUT_REMOVE":
    case "SHORTCUT_OPEN":
    case "WORKSPACE_RESTORE":
      return str("id");
    case "WORKSPACE_UNHIDE":
      return (
        str("id") &&
        (a.restoreAndActivate === undefined ||
          typeof a.restoreAndActivate === "boolean")
      );
    case "WORKSPACE_RESUME":
      return str("id") && str("savedTabId", true);
    case "WORKSPACE_REORDER":
      return (
        Array.isArray(a.ids) &&
        a.ids.length <= 100 &&
        a.ids.every((id) => typeof id === "string")
      );
    case "TAB_ADD":
      return (
        str("workspaceId") &&
        int("tabId", true) &&
        (a.activate === undefined || typeof a.activate === "boolean")
      );
    case "TAB_CREATE_BLANK":
      return str("workspaceId");
    case "TAB_MOVE_WORKSPACE":
      return str("workspaceId") && str("sourceWorkspaceId") && int("tabId");
    case "TAB_FOCUS":
      return int("tabId");
    case "TAB_REMOVE":
      return int("tabId") && typeof a.close === "boolean";
    case "SAVED_TAB_REMOVE":
      return str("workspaceId") && str("id");
    case "TAB_MOVE":
      return int("tabId") && int("index");
    case "GROUP_ADOPT":
      return str("workspaceId") && int("groupId");
    case "GROUP_IMPORT":
      return int("groupId");
    case "PAGE_MOVE":
      return (
        str("workspaceId") &&
        str("source") &&
        str("target") &&
        parsePageKey(a.source as string) !== undefined &&
        parsePageKey(a.target as string) !== undefined &&
        typeof a.after === "boolean"
      );
    case "SHORTCUT_MOVE_WORKSPACE":
      return str("id") && str("sourceWorkspaceId") && str("workspaceId");
    case "SHORTCUT_SAVE":
      return str("id", true) && str("workspaceId") && str("name") && str("url") && int("tabId", true);
    case "SETTINGS": {
      const s = a.settings as Settings | undefined;
      return Boolean(
        s &&
        typeof s === "object" &&
        typeof s.autoGroup === "boolean" &&
        (s.closeGroupTabs === undefined || typeof s.closeGroupTabs === "boolean") &&
        (s.clearPagesOnGroupClose === undefined || typeof s.clearPagesOnGroupClose === "boolean") &&
        (s.language === undefined || s.language === "auto" || s.language === "zh" || s.language === "en"),
      );
    }
    case "IMPORT":
      try {
        validateConfig(a.config);
        return true;
      } catch {
        return false;
      }
    case "APP_LINK":
      return (
        str("appId") &&
        str("workspaceId") &&
        (a.remove === undefined || typeof a.remove === "boolean")
      );
    case "NATIVE":
      if (a.method === "APP_CHECK_PORTS") {
        return Array.isArray(a.ports) && a.ports.length >= 1 && a.ports.length <= 2 &&
          a.ports.every((port) => Number.isInteger(port) && port >= 1 && port <= 65535);
      }
      return (
        a.ports === undefined &&
        (a.openInWorkspace === undefined ||
          (a.method === "APP_START" && typeof a.openInWorkspace === "boolean")) &&
        [
          "PICK_DIRECTORY",
          "APP_LIST",
          "APP_STATUS",
          "APP_START",
          "APP_STOP",
          "APP_LOGS",
          "APP_CONFIG",
          "APP_REGISTER",
          "APP_UNREGISTER",
        ].includes(String(a.method)) &&
        str("appId", true) &&
        str("workspaceId", true) &&
        (["APP_LIST", "PICK_DIRECTORY"].includes(String(a.method)) || typeof a.appId === "string") &&
        (a.method !== "APP_REGISTER" ||
          Boolean(a.config && typeof a.config === "object"))
      );
    default:
      return false;
  }
}
