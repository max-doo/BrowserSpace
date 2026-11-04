import type {
  Action,
  Config,
  View,
} from "../../../../packages/contracts/workspace";
import {
  validateConfig,
  validUrl,
} from "../../../../packages/contracts/workspace";
export const extension =
  typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
let windowId: number | undefined;
let preview: Config = {
  version: 1,
  workspaces: [
    {
      id: "preview",
      name: "工作区",
      color: "blue",
      createdAt: new Date().toISOString(),
    },
  ],
  shortcuts: [],
  apps: [],
  settings: { autoGroup: false },
};
export async function send<T = View>(action: Action): Promise<T> {
  if (!extension) {
    if (action.type === "NATIVE") throw new Error("请在扩展中连接本地组件");
    if (action.type === "WORKSPACE_SAVE") {
      const w = preview.workspaces.find((w) => w.id === action.id);
      if (w) Object.assign(w, { name: action.name, color: action.color });
      else
        preview.workspaces.push({
          id: crypto.randomUUID(),
          name: action.name,
          color: action.color,
          createdAt: new Date().toISOString(),
        });
    }
    if (action.type === "WORKSPACE_REMOVE" && preview.workspaces.length > 1)
      preview.workspaces = preview.workspaces.filter((w) => w.id !== action.id);
    if (action.type === "SHORTCUT_SAVE")
      preview.shortcuts.push({
        id: crypto.randomUUID(),
        workspaceId: action.workspaceId,
        name: action.name,
        url: validUrl(action.url),
      });
    if (action.type === "SHORTCUT_MOVE") {
      const items = preview.shortcuts.filter((s) => s.workspaceId === action.workspaceId);
      const source = items.findIndex((s) => s.id === action.id);
      const target = items.findIndex((s) => s.id === action.targetId);
      if (source >= 0 && target >= 0 && source !== target) {
        const [item] = items.splice(source, 1);
        items.splice(items.findIndex((s) => s.id === action.targetId) + (action.after ? 1 : 0), 0, item);
        let index = 0;
        preview.shortcuts = preview.shortcuts.map((s) => s.workspaceId === action.workspaceId ? items[index++] : s);
      }
    }
    if (action.type === "SHORTCUT_REMOVE")
      preview.shortcuts = preview.shortcuts.filter((s) => s.id !== action.id);
    if (action.type === "SETTINGS") preview.settings = action.settings;
    if (action.type === "IMPORT") preview = validateConfig(action.config);
    return {
      config: structuredClone(preview),
      activeId:
        action.type === "WORKSPACE_ACTIVATE"
          ? action.id
          : preview.workspaces[0].id,
      windowId: 1,
      tabs: [],
      savedTabs: [],
      iconSources: {},
      unboundGroups: [],
    } as T;
  }
  if (windowId === undefined) {
    windowId = (await chrome.windows.getCurrent()).id;
    if (windowId === undefined) throw new Error("无法读取当前窗口");
  }
  const response = await chrome.runtime.sendMessage({ action, windowId });
  if (!response?.ok)
    throw Object.assign(new Error(response?.error?.message || "后台未响应，请重新打开侧栏"), { code: response?.error?.code });
  return response.data as T;
}
