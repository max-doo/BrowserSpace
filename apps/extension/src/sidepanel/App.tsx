import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Ellipsis, File, Pencil, Pin, PinOff, Plus, Settings, Square, X } from "lucide-react";
import {
  colors,
  type Action,
  type AppConfig,
  type AppInfo,
  type Color,
  type Config,
  type Shortcut,
  type View,
} from "../../../../packages/contracts/workspace";
import { extension, send } from "../infra/client";
import { pageRows } from "./page-rows";
import "./style.css";

const icons = {
  plus: Plus,
  settings: Settings,
  more: Ellipsis,
  close: X,
  tab: File,
  stop: Square,
  edit: Pencil,
  pin: Pin,
  unpin: PinOff,
} as const;
type IconName = keyof typeof icons;
const statusNames = {
  stopped: "未运行",
  starting: "正在启动",
  ready: "运行中",
  failed: "启动失败",
  port_conflict: "端口占用",
};
export function Icon({ name }: { name: IconName }) {
  const LucideIcon = icons[name];
  return <LucideIcon size={19} strokeWidth={1.75} aria-hidden="true" />;
}
function TabIcon({ src, pageUrl, revision = 0 }: { src?: string; pageUrl?: string; revision?: number }) {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  let cached: string | undefined;
  if (extension && pageUrl) {
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.set("pageUrl", pageUrl);
    url.searchParams.set("size", "32");
    if (revision) url.searchParams.set("v", String(revision));
    cached = url.toString();
  }
  const source = [src, cached].find((candidate) => candidate && !failedSources.includes(candidate));
  return source ? (
    <img className="favicon" src={source} alt="" onError={() => setFailedSources((failed) => [...failed, source])} />
  ) : (
    <Icon name="tab" />
  );
}
function Tool({
  label,
  icon,
  onClick,
  disabled = false,
}: {
  label: string;
  icon: IconName;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className="icon-button"
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
    </button>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-heading">
        <h2>{title}</h2>
        <Tool label="关闭" icon="close" onClick={close} />
      </div>
      {children}
    </dialog>
  );
}
type Editor =
  | { kind: "workspace"; id?: string }
  | { kind: "shortcut"; item?: Shortcut }
  | { kind: "app"; config?: AppConfig }
  | { kind: "delete" }
  | { kind: "settings" }
  | { kind: "logs"; name: string; text: string };
export default function App() {
  const [view, setView] = useState<View>();
  const [showApps, setShowApps] = useState(false);
  const [iconRevisions, setIconRevisions] = useState<Record<string, number>>({});
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!addMenuOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!addMenuRef.current?.contains(event.target as Node)) setAddMenuOpen(false);
    };
    const focusOutside = (event: FocusEvent) => {
      if (!addMenuRef.current?.contains(event.target as Node)) setAddMenuOpen(false);
    };
    const blur = () => setAddMenuOpen(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAddMenuOpen(false);
        addMenuRef.current?.querySelector<HTMLButtonElement>(".add-row")?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", focusOutside);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", focusOutside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("blur", blur);
    };
  }, [addMenuOpen]);
  useEffect(() => {
    const closeOutside = (event: Event) => {
      document.querySelectorAll<HTMLDetailsElement>("details.menu[open]").forEach((menu) => {
        if (!menu.contains(event.target as Node)) menu.open = false;
      });
    };
    const closeOnSelection = (event: MouseEvent) => {
      const target = event.target as Element;
      const button = target.closest(".menu-content button");
      const menu = button?.closest<HTMLDetailsElement>("details.menu");
      if (menu) menu.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const menu = document.querySelector<HTMLDetailsElement>("details.menu[open]");
      if (!menu) return;
      menu.open = false;
      menu.querySelector<HTMLElement>("summary")?.focus();
      event.preventDefault();
    };
    const blur = () => {
      document.querySelectorAll<HTMLDetailsElement>("details.menu[open]").forEach((menu) => {
        menu.open = false;
      });
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("click", closeOnSelection);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("click", closeOnSelection);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("blur", blur);
    };
  }, []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [editor, setEditorState] = useState<Editor>();
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [hostError, setHostError] = useState("");
  const [starting, setStarting] = useState<string[]>([]);
  const [formError, setFormError] = useState("");
  useEffect(() => {
    if (!extension) return;
    const updated = (_tabId: number, change: { favIconUrl?: string; status?: string }, tab: chrome.tabs.Tab) => {
      if (change.favIconUrl === undefined && change.status !== "complete") return;
      const pageUrl = tab.url || tab.pendingUrl;
      if (pageUrl) setIconRevisions((previous) => ({ ...previous, [pageUrl]: (previous[pageUrl] || 0) + 1 }));
    };
    chrome.tabs.onUpdated.addListener(updated);
    return () => chrome.tabs.onUpdated.removeListener(updated);
  }, []);
  const refresh = useCallback(async () => {
    try {
      setView(await send({ type: "VIEW" }));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  const loadApps = useCallback(async () => {
    try {
      setApps(await send<AppInfo[]>({ type: "NATIVE", method: "APP_LIST" }));
      setHostError("");
    } catch (e) {
      setHostError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (!extension || apps.length === 0) return;
    const timer = setInterval(() => void loadApps(), 5000);
    return () => clearInterval(timer);
  }, [apps.length, loadApps]);
  useEffect(() => {
    const initial = setTimeout(() => {
      void refresh();
      void loadApps();
    }, 0);
    if (!extension) return () => clearTimeout(initial);
    let timer: ReturnType<typeof setTimeout>;
    const listener = (m: { type?: string }) => {
      if (m.type === "CHANGED") {
        clearTimeout(timer);
        timer = setTimeout(() => void refresh(), 80);
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => {
      clearTimeout(initial);
      clearTimeout(timer);
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, [refresh, loadApps]);
  const setEditor = (next: Editor | undefined) => {
    setFormError("");
    setEditorState(next);
  };
  async function act(action: Action, close = false) {
    setBusy(true);
    setError("");
    try {
      const next = await send<View>(action);
      if (action.type !== "NATIVE") setView(next);
      if (close) setEditor(undefined);
      return true;
    } catch (e) {
      const text = (e as Error).message;
      setError(text);
      setFormError(text);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function appAction(app: AppInfo, method: "APP_START" | "APP_STOP") {
    if (starting.includes(app.appId) || !view) return;
    setStarting((prev) => [...prev, app.appId]);
    setError("");
    try {
      if (method === "APP_START" && !view.config.apps.some((link) => link.appId === app.appId && link.workspaceId === view.activeId)) {
        await send({ type: "APP_LINK", appId: app.appId, workspaceId: view.activeId });
      }
      await send({
        type: "NATIVE",
        method,
        appId: app.appId,
        workspaceId: view.activeId,
      });
      await loadApps();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      await loadApps();
    } finally {
      setStarting((prev) => prev.filter((id) => id !== app.appId));
    }
  }
  async function submit(
    event: FormEvent<HTMLFormElement>,
    action: (data: FormData) => Action,
  ) {
    event.preventDefault();
    setFormError("");
    try {
      await act(action(new FormData(event.currentTarget)), true);
    } catch (e) {
      setFormError((e as Error).message);
    }
  }
  if (!view)
    return (
      <div className="boot" role="status">
        {error || "加载中…"}
        {error && <button onClick={() => void refresh()}>重试</button>}
      </div>
    );
  const workspace = view.config.workspaces.find((w) => w.id === view.activeId)!;
  const tabs = view.tabs.filter((t) => t.workspaceId === workspace.id),
    shortcuts = view.config.shortcuts.filter(
      (s) => s.workspaceId === workspace.id,
    );
  const close = () => setEditor(undefined);
  const text = (data: FormData, key: string) => String(data.get(key) || "");
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(view.config, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "workspaces.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="panel">
      <header className="app-header">
        <span className="brand">Workspace</span>
        <div className="header-tools">
          {!extension && <span className="preview-badge">预览</span>}
          <Tool
            label="设置"
            icon="settings"
            onClick={() => setEditor({ kind: "settings" })}
          />
        </div>
      </header>
      <nav className="workspace-switcher" aria-label="工作区">
        {view.config.workspaces.map((w) => (
          <button
            key={w.id}
            aria-pressed={!showApps && w.id === workspace.id}
            title={w.name}
            draggable
            onDragStart={(e) => e.dataTransfer.setData("workspace", w.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const tabId = e.dataTransfer.getData("tab");
              if (tabId)
                void act({
                  type: "TAB_MOVE_WORKSPACE",
                  workspaceId: w.id,
                  sourceWorkspaceId: workspace.id,
                  tabId: Number(tabId),
                });
              const from = e.dataTransfer.getData("workspace");
              if (from && from !== w.id) {
                const ids = view.config.workspaces
                  .map((w) => w.id)
                  .filter((id) => id !== from);
                ids.splice(ids.indexOf(w.id), 0, from);
                void act({ type: "WORKSPACE_REORDER", ids });
              }
            }}
            onClick={() => { setShowApps(false); void act({ type: "WORKSPACE_ACTIVATE", id: w.id }); }}
          >
            <span className={`dot ${w.color}`} />
            <span>{w.name}</span>
          </button>
        ))}
        <Tool
          label="新建工作区"
          icon="plus"
          onClick={() => setEditor({ kind: "workspace" })}
        />
        <button type="button" aria-pressed={showApps} onClick={() => { setShowApps(true); void loadApps(); }}>
          <span>本地应用</span>
        </button>
      </nav>
      <main>
        {!showApps && <>
        <div className="section-heading">
          <h1>{workspace.name}</h1>
          <details className="menu">
            <summary aria-label="工作区操作" title="工作区操作">
              <Icon name="more" />
            </summary>
            <div className="menu-content">
              <button
                onClick={() =>
                  setEditor({ kind: "workspace", id: workspace.id })
                }
              >
                编辑工作区
              </button>
              <button
                onClick={() =>
                  void act({ type: "WORKSPACE_RESTORE", id: workspace.id })
                }
              >
                打开所有固定页面
              </button>
              <button
                onClick={() => {
                  const ids = view.config.workspaces.map((w) => w.id),
                    i = ids.indexOf(workspace.id);
                  if (i > 0) {
                    [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
                    void act({ type: "WORKSPACE_REORDER", ids });
                  }
                }}
              >
                向前移动
              </button>
              <button
                onClick={() => {
                  const ids = view.config.workspaces.map((w) => w.id),
                    i = ids.indexOf(workspace.id);
                  if (i < ids.length - 1) {
                    [ids[i], ids[i + 1]] = [ids[i + 1], ids[i]];
                    void act({ type: "WORKSPACE_REORDER", ids });
                  }
                }}
              >
                向后移动
              </button>
              <button
                className="danger"
                disabled={view.config.workspaces.length === 1}
                onClick={() => setEditor({ kind: "delete" })}
              >
                删除工作区
              </button>
            </div>
          </details>
        </div>
        <section aria-label="标签页" className="tabs">
          <ul>
            {pageRows(tabs, shortcuts).map(({ tab: t, shortcut: pinned }) => (
              <li
                className={`row ${t?.active ? "active" : ""}`}
                key={pinned ? `pinned:${pinned.id}` : `tab:${t!.id}`}
                draggable={Boolean(t)}
                onDragStart={(e) => { if (t) e.dataTransfer.setData("tab", String(t.id)); }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const source = Number(e.dataTransfer.getData("tab"));
                  if (t && source && source !== t.id)
                    void act({
                      type: "TAB_MOVE",
                      tabId: source,
                      index: view.tabs.findIndex((tab) => tab.id === t.id),
                    });
                }}
              >
                <button
                  className="row-main"
                  title={pinned?.url || t?.url}
                  onClick={() => {
                    if (t) void act({ type: "TAB_FOCUS", tabId: t.id });
                    else if (pinned) void act({ type: "SHORTCUT_OPEN", id: pinned.id });
                  }}
                >
                  <TabIcon
                    key={`${t?.id ?? "closed"}:${iconRevisions[pinned?.url || t?.url || ""] || 0}`}
                    src={t?.favicon}
                    pageUrl={pinned?.url}
                    revision={iconRevisions[pinned?.url || ""]}
                  />
                  <span>{pinned?.name || t?.title}</span>
                  {pinned && <Pin className="pin-indicator" size={14} aria-label="已固定" />}
                  {t?.loading && (
                    <span
                      className="loading-dot"
                      role="img"
                      aria-label="加载中"
                    />
                  )}
                </button>
                <div className="row-tools">
                  <Tool
                    label={pinned ? `取消固定 ${pinned.name}` : `固定 ${t?.title}`}
                    icon={pinned ? "unpin" : "pin"}
                    onClick={() => {
                      if (pinned) void act({ type: "SHORTCUT_REMOVE", id: pinned.id });
                      else if (t) void act({ type: "SHORTCUT_SAVE", workspaceId: workspace.id, name: t.title, url: t.url });
                    }}
                  />
                  {pinned && <Tool label={`编辑 ${pinned.name}`} icon="edit" onClick={() => setEditor({ kind: "shortcut", item: pinned })} />}
                  {t && <>
                  <details className="menu">
                    <summary title="移动标签" aria-label="移动标签">
                      <Icon name="more" />
                    </summary>
                    <div className="menu-content">
                      {view.config.workspaces
                        .filter((w) => w.id !== workspace.id)
                        .map((w) => (
                          <button
                            key={w.id}
                            onClick={() =>
                              void act({
                                type: "TAB_MOVE_WORKSPACE",
                                workspaceId: w.id,
                                sourceWorkspaceId: workspace.id,
                                tabId: t.id,
                              })
                            }
                          >
                            {w.name}
                          </button>
                        ))}
                      <button
                        onClick={() =>
                          void act({
                            type: "TAB_REMOVE",
                            tabId: t.id,
                            close: false,
                          })
                        }
                      >
                        移出工作区
                      </button>
                    </div>
                  </details>
                  <Tool
                    label={`关闭 ${t.title}`}
                    icon="close"
                    onClick={() =>
                      void act({ type: "TAB_REMOVE", tabId: t.id, close: true })
                    }
                  />
                  </>}
                </div>
              </li>
            ))}
          </ul>
          <div className="add-menu" ref={addMenuRef}>
            <button
              className="add-row"
              type="button"
              aria-expanded={addMenuOpen}
              aria-controls="add-page-menu"
              onClick={() => setAddMenuOpen((open) => !open)}
            >
              <Icon name="plus" />
              <span>添加页面</span>
            </button>
            {addMenuOpen && (
              <div className="add-menu-content" id="add-page-menu">
                <button onClick={() => {
                  setAddMenuOpen(false);
                  void act({ type: "TAB_ADD", workspaceId: workspace.id });
                }}>添加当前标签</button>
                <button onClick={() => {
                  setAddMenuOpen(false);
                  setEditor({ kind: "shortcut" });
                }}>添加网址</button>
                {view.tabs.filter((t) => t.groupId === -1 && !t.pinned && !t.appId).map((t) => (
                  <button title={t.url} key={t.id} onClick={() => {
                    setAddMenuOpen(false);
                    void act({ type: "TAB_ADD", workspaceId: workspace.id, tabId: t.id });
                  }}>
                    <TabIcon src={t.favicon} />
                    <span>{t.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
        </>}
        {showApps && <section className="local-apps">
          <div className="section-heading">
            <h2>本地应用</h2>
            <Tool
              label="添加本地应用"
              icon="plus"
              onClick={() => {
                void loadApps();
                setEditor({ kind: "app" });
              }}
            />
          </div>
          {apps.length === 0 && !hostError && <p className="muted">暂无本地应用，点击右上角添加。</p>}
          {hostError && <div className="error" role="alert">{hostError}</div>}
          {apps.map((app) => {
            const tab = view.tabs.find((item) => item.appId === app.appId);
            return <div className={`row ${tab?.active ? "active" : ""}`} key={app.appId}>
              <button
                className="row-main"
                title={
                  app.error || `${statusNames[app.status]}${app.previewUrl ? ` · ${app.previewUrl}` : " · 启动后识别地址"}`
                }
                disabled={starting.includes(app.appId)}
                onClick={() => {
                  if (tab && app.status === "ready") void act({ type: "TAB_FOCUS", tabId: tab.id });
                  else void appAction(app, "APP_START");
                }}
              >
                <span
                  role="img"
                  aria-label={
                    statusNames[
                      starting.includes(app.appId) ? "starting" : app.status
                    ]
                  }
                  className={`app-status ${starting.includes(app.appId) ? "starting" : app.status}`}
                />
                {(tab || app.previewUrl) && <TabIcon
                  key={`${tab?.id ?? "closed"}:${iconRevisions[tab?.url || app.previewUrl] || 0}`}
                  src={tab?.favicon}
                  pageUrl={app.previewUrl || tab?.url}
                  revision={iconRevisions[app.previewUrl]}
                />}
                <span>{tab?.title || app.displayName}</span>
              </button>
              <div className="row-tools">
                {tab && (
                  <Tool label={`关闭 ${app.displayName} 的页面`} icon="close" onClick={() => void act({ type: "TAB_REMOVE", tabId: tab.id, close: true })} />
                )}
                {app.managedByHost && (
                  <Tool
                    label="停止"
                    icon="stop"
                    onClick={() => void appAction(app, "APP_STOP")}
                    disabled={starting.includes(app.appId)}
                  />
                )}
                <details className="menu">
                  <summary
                    aria-label={`${app.displayName} 操作`}
                    title="应用操作"
                  >
                    <Icon name="more" />
                  </summary>
                  <div className="menu-content">
                    <button
                      onClick={() => {
                        void send<AppConfig>({
                          type: "NATIVE",
                          method: "APP_CONFIG",
                          appId: app.appId,
                        })
                          .then((config) => setEditor({ kind: "app", config }))
                          .catch((e) => setError(e.message));
                      }}
                    >
                      编辑
                    </button>
                    <button
                      onClick={() => {
                        void send<{ text: string }>({
                          type: "NATIVE",
                          method: "APP_LOGS",
                          appId: app.appId,
                        })
                          .then((log) =>
                            setEditor({
                              kind: "logs",
                              name: app.displayName,
                              text: log.text,
                            }),
                          )
                          .catch((e) => setError(e.message));
                      }}
                    >
                      日志
                    </button>
                    <button
                      onClick={() =>
                        void appAction(app, "APP_STOP").then(() =>
                          appAction(app, "APP_START"),
                        )
                      }
                    >
                      重新启动
                    </button>
                  </div>
                </details>
              </div>
            </div>;
          })}
        </section>}
        {error && !editor && (
          <div className="error" role="alert">
            <span>{error}</span>
            <Tool label="关闭错误" icon="close" onClick={() => setError("")} />
          </div>
        )}
      </main>
      {editor && (
        <Modal
          title={
            editor.kind === "workspace"
              ? editor.id
                ? "编辑工作区"
                : "新建工作区"
              : editor.kind === "shortcut"
                ? editor.item ? "编辑固定页面" : "添加固定页面"
                : editor.kind === "delete"
                  ? "删除工作区"
                  : editor.kind === "settings"
                    ? "设置"
                    : editor.kind === "logs"
                        ? editor.name
                        : editor.config
                          ? "编辑应用"
                          : "添加应用"
          }
          close={close}
        >
          {editor.kind === "workspace" && (
            <form
              onSubmit={(e) =>
                void submit(e, (data) => ({
                  type: "WORKSPACE_SAVE",
                  id: editor.id,
                  name: text(data, "name"),
                  color: text(data, "color") as Color,
                }))
              }
            >
              <label>
                名称
                <input
                  name="name"
                  autoFocus
                  required
                  maxLength={60}
                  defaultValue={editor.id ? workspace.name : ""}
                />
              </label>
              <label>
                颜色
                <select
                  name="color"
                  defaultValue={editor.id ? workspace.color : "blue"}
                >
                  {colors.map((c, i) => (
                    <option key={c} value={c}>
                      {
                        ["蓝", "绿", "橙", "紫", "粉", "青", "红", "黄", "灰"][
                          i
                        ]
                      }
                    </option>
                  ))}
                </select>
              </label>
              <button className="primary" disabled={busy}>
                保存
              </button>
            </form>
          )}
          {editor.kind === "shortcut" && (
            <form
              onSubmit={(e) =>
                void submit(e, (data) => ({
                  type: "SHORTCUT_SAVE",
                  id: editor.item?.id || undefined,
                  workspaceId: workspace.id,
                  name: text(data, "name"),
                  url: text(data, "url"),
                }))
              }
            >
              <label>
                名称
                <input
                  name="name"
                  required
                  autoFocus
                  defaultValue={editor.item?.name}
                />
              </label>
              <label>
                地址
                <input
                  name="url"
                  type="url"
                  required
                  defaultValue={editor.item?.url}
                />
              </label>
              <button className="primary" disabled={busy}>
                保存
              </button>
            </form>
          )}
          {editor.kind === "delete" && (
            <form
              onSubmit={(e) =>
                void submit(e, (data) => ({
                  type: "WORKSPACE_REMOVE",
                  id: workspace.id,
                  closeTabs: data.get("closeTabs") === "on",
                }))
              }
            >
              <p>删除“{workspace.name}”？</p>
              <label className="check">
                <input type="checkbox" name="closeTabs" />
                同时关闭关联标签
              </label>
              <button className="danger-button" disabled={busy}>
                删除
              </button>
            </form>
          )}
          {editor.kind === "settings" && (
            <div className="settings">
              <label className="check">
                <input
                  type="checkbox"
                  checked={view.config.settings.autoGroup}
                  onChange={(e) =>
                    void act({
                      type: "SETTINGS",
                      settings: {
                        ...view.config.settings,
                        autoGroup: e.target.checked,
                      },
                    })
                  }
                />
                新标签自动加入当前工作区
              </label>
              <label>
                工作区显示
                <select
                  value={view.config.settings.mode}
                  onChange={(e) =>
                    void act({
                      type: "SETTINGS",
                      settings: {
                        ...view.config.settings,
                        mode: e.target.value as "groups" | "windows",
                      },
                    })
                  }
                >
                  <option value="groups">标签组折叠</option>
                  <option value="windows">独立窗口</option>
                </select>
              </label>
              <div className="settings-actions">
                <button onClick={download}>导出配置</button>
                <label className="file-button">
                  导入配置
                  <input
                    type="file"
                    accept=".json"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      try {
                        if (file.size > 1024 * 1024)
                          throw new Error("文件过大");
                        const config = JSON.parse(await file.text()) as Config;
                        if (confirm("替换工作区配置？已有标签将保留。"))
                          await act({ type: "IMPORT", config }, true);
                      } catch (e) {
                        setFormError((e as Error).message);
                      }
                    }}
                  />
                </label>
              </div>
              <button
                onClick={() => {
                  if (extension)
                    void chrome.tabs.create({
                      url: "chrome://extensions/shortcuts",
                    });
                }}
              >
                设置快捷键
              </button>
              <details>
                <summary>本地组件</summary>
                <p className="muted">{hostError || "已连接"}</p>
                {hostError && (
                  <>
                    <code className="install-command">{String.raw`powershell -ExecutionPolicy Bypass -File "D:\Project\workspace-extension\installers\windows\install.ps1" -ExtensionId ${extension ? chrome.runtime.id : "扩展ID"}`}</code>
                    <button
                      onClick={() =>
                        void navigator.clipboard.writeText(
                          String.raw`powershell -ExecutionPolicy Bypass -File "D:\Project\workspace-extension\installers\windows\install.ps1" -ExtensionId ${extension ? chrome.runtime.id : ""}`,
                        )
                      }
                    >
                      复制安装命令
                    </button>
                  </>
                )}
                <button onClick={() => void loadApps()}>重新连接</button>
              </details>
            </div>
          )}
          {editor.kind === "logs" && (
            <pre className="logs">{editor.text || "暂无日志"}</pre>
          )}
          {editor.kind === "app" && (
            <>
              {hostError ? (
                <div className="error">
                  {hostError}
                  <button onClick={() => setEditor({ kind: "settings" })}>
                    安装本地组件
                  </button>
                </div>
              ) : (
                <AppEditor
                  config={editor.config}
                  busy={busy}
                  save={async (config) => {
                    setBusy(true);
                    try {
                      await send({
                        type: "NATIVE",
                        method: "APP_REGISTER",
                        appId: config.appId,
                        config,
                      });
                      await act(
                        {
                          type: "APP_LINK",
                          appId: config.appId,
                          workspaceId: workspace.id,
                        },
                        true,
                      );
                      await loadApps();
                    } catch (e) {
                      setFormError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  remove={
                    editor.config
                      ? async () => {
                          if (
                            !confirm("删除此应用配置？正在运行的服务会保留。")
                          )
                            return;
                          try {
                            await send({
                              type: "NATIVE",
                              method: "APP_UNREGISTER",
                              appId: editor.config!.appId,
                            });
                            await act(
                              {
                                type: "APP_LINK",
                                appId: editor.config!.appId,
                                workspaceId: workspace.id,
                                remove: true,
                              },
                              true,
                            );
                            await loadApps();
                          } catch (e) {
                            setFormError((e as Error).message);
                          }
                        }
                      : undefined
                  }
                />
              )}
            </>
          )}
          {formError && (
            <p className="error" role="alert">
              {formError}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
function AppEditor({
  config,
  busy,
  save,
  remove,
}: {
  config?: AppConfig;
  busy: boolean;
  save: (config: AppConfig) => Promise<void>;
  remove?: () => Promise<void>;
}) {
  const [template, setTemplate] = useState("custom");
  const [parseError, setParseError] = useState("");
  const templates: Record<
    string,
    { executable: string; args: string; url: string }
  > = {
    vite: {
      executable: "npm.cmd",
      args: '["run","dev","--","--host","127.0.0.1","--port","5173"]',
      url: "",
    },
    next: {
      executable: "npm.cmd",
      args: '["run","dev","--","--hostname","127.0.0.1","--port","3000"]',
      url: "",
    },
    fastapi: {
      executable: "python.exe",
      args: '["-m","uvicorn","main:app","--host","127.0.0.1","--port","8000"]',
      url: "",
    },
  };
  const selected = templates[template];
  return (
    <form
      key={template}
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        let args: unknown;
        let environment: Record<string, string>;
        try {
          args = JSON.parse(String(d.get("args")));
          environment = JSON.parse(
            String(d.get("environment") || "{}"),
          ) as Record<string, string>;
        } catch {
          setParseError("参数和环境变量需要有效的 JSON");
          return;
        }
        setParseError("");
        void save({
          appId: config?.appId || crypto.randomUUID(),
          displayName: String(d.get("name")),
          workingDirectory: String(d.get("directory")),
          executable: String(d.get("executable")),
          arguments: args as string[],
          previewUrl: String(d.get("url")),
          healthUrl: String(d.get("health")),
          startupTimeoutMs: Number(d.get("timeout")) * 1000,
          environment,
          approvedByUser: true,
        });
      }}
    >
      {!config && (
        <label>
          项目类型
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
          >
            <option value="custom">自定义</option>
            <option value="vite">Vite</option>
            <option value="next">Next.js</option>
            <option value="fastapi">FastAPI</option>
          </select>
        </label>
      )}
      <label>
        名称
        <input name="name" required defaultValue={config?.displayName} />
      </label>
      <label>
        项目目录
        <input
          name="directory"
          required
          placeholder="D:\Projects\my-app"
          defaultValue={config?.workingDirectory}
        />
      </label>
      <label>
        启动程序
        <input
          name="executable"
          required
          placeholder="npm.cmd"
          defaultValue={config?.executable || selected?.executable}
        />
      </label>
      <label>
        参数
        <textarea
          name="args"
          required
          rows={3}
          spellCheck={false}
          defaultValue={
            JSON.stringify(config?.arguments) || selected?.args || "[]"
          }
          onChange={(e) => e.currentTarget.setCustomValidity("")}
        />
      </label>
      <label>
        访问地址（留空时启动后自动识别）
        <input
          name="url"
          type="url"
          placeholder="自动识别，或手动输入本机地址"
          defaultValue={config?.previewUrl || selected?.url}
        />
      </label>
      <details>
        <summary>启动选项</summary>
        <label>
          环境变量
          <textarea
            name="environment"
            rows={3}
            spellCheck={false}
            defaultValue={JSON.stringify(config?.environment || {})}
          />
        </label>
        <label>
          健康检查地址
          <input name="health" type="url" defaultValue={config?.healthUrl} />
        </label>
        <label>
          启动超时（秒）
          <input
            name="timeout"
            type="number"
            min={5}
            max={180}
            defaultValue={(config?.startupTimeoutMs || 30000) / 1000}
          />
        </label>
      </details>
      <div className="form-actions">
        <button className="primary" disabled={busy}>
          保存
        </button>
        {remove && (
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => void remove()}
          >
            删除应用
          </button>
        )}
      </div>
      {parseError && (
        <p className="error" role="alert">
          {parseError}
        </p>
      )}
    </form>
  );
}
