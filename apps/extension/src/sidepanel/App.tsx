import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { AppWindow, ChevronDown, ChevronRight, Ellipsis, File, History, LayoutGrid, List, Pencil, Pin, PinOff, Plus, Search, Settings, Square, X } from "lucide-react";
import {
  colors,
  type Action,
  type AppConfig,
  type AppInfo,
  type Color,
  type Config,
  type Shortcut,
  type View,
  type Workspace,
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
  grid: LayoutGrid,
} as const;
type IconName = keyof typeof icons;
const statusNames = {
  stopped: "未运行",
  starting: "正在启动",
  ready: "运行中",
  failed: "启动失败",
  port_conflict: "端口占用",
};
export function Icon({ name, size = 15, strokeWidth = 1.8 }: { name: IconName; size?: number; strokeWidth?: number }) {
  const LucideIcon = icons[name];
  return <LucideIcon size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
}
function TabIcon({ src, pageUrl, storedImage, fallbackSrc, revision = 0 }: { src?: string; pageUrl?: string; storedImage?: string; fallbackSrc?: string; revision?: number }) {
  const [failedSources, setFailedSources] = useState<string[]>([]);
  let cached: string | undefined;
  if (extension && pageUrl) {
    const url = new URL(chrome.runtime.getURL("/_favicon/"));
    url.searchParams.set("pageUrl", pageUrl);
    url.searchParams.set("size", "32");
    if (revision) url.searchParams.set("v", String(revision));
    cached = url.toString();
  }
  const source = [src, storedImage, cached, fallbackSrc].find((candidate) => candidate && !failedSources.includes(candidate));
  return source ? (
    <img className="favicon" src={source} alt="" onError={() => setFailedSources((failed) => [...failed, source])} />
  ) : (
    <Icon name="tab" />
  );
}
function sameOrigin(first?: string, second?: string) {
  try {
    return Boolean(first && second && new URL(first).origin === new URL(second).origin);
  } catch {
    return false;
  }
}
function Tool({
  label,
  icon,
  onClick,
  disabled = false,
  className = "",
  size = 14,
}: {
  label: string;
  icon: IconName;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  size?: number;
}) {
  return (
    <button
      className={`icon-button ${className}`.trim()}
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}
const colorNames: Record<Color, string> = {
  blue: "蓝", green: "绿", orange: "橙", purple: "紫", pink: "粉",
  cyan: "青", red: "红", yellow: "黄", grey: "灰",
};

function ColorPicker({ initialColor }: { initialColor: Color }) {
  const [selected, setSelected] = useState(initialColor);
  const [active, setActive] = useState(initialColor);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const options = optionsRef.current;
    if (!open || !trigger || !options) return;
    const position = () => {
      const bounds = trigger.getBoundingClientRect();
      const gap = 6, margin = 8, desiredHeight = 220;
      const below = window.innerHeight - bounds.bottom - gap - margin;
      const above = bounds.top - gap - margin;
      const placeAbove = below < desiredHeight && above > below;
      const available = Math.max(0, placeAbove ? above : below);
      const height = Math.min(desiredHeight, available);
      Object.assign(options.style, {
        left: `${bounds.left}px`, width: `${bounds.width}px`, maxHeight: `${height}px`,
        top: placeAbove ? `${Math.max(margin, bounds.top - gap - height)}px` : `${bounds.bottom + gap}px`,
      });
    };
    position();
    options.showPopover();
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      if (options.matches(":popover-open")) options.hidePopover();
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);
  useEffect(() => {
    const options = optionsRef.current;
    const item = document.getElementById(`workspace-color-${active}`);
    if (!open || !options || !item) return;
    if (item.offsetTop < options.scrollTop) options.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > options.scrollTop + options.clientHeight)
      options.scrollTop = item.offsetTop + item.offsetHeight - options.clientHeight;
  }, [active, open]);
  const select = (color: Color) => {
    setSelected(color);
    setActive(color);
    setOpen(false);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const offset = event.key === "ArrowDown" ? 1 : -1;
      const index = colors.indexOf(open ? active : selected);
      setActive(open ? colors[(index + offset + colors.length) % colors.length] : selected);
      setOpen(true);
    } else if (open && (event.key === "Home" || event.key === "End")) {
      event.preventDefault();
      setActive(colors[event.key === "Home" ? 0 : colors.length - 1]);
    } else if (open && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      select(active);
    }
  };
  return (
    <div className="color-field" ref={ref} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <span id="workspace-color-label">颜色</span>
      <input type="hidden" name="color" value={selected} />
      <button ref={triggerRef} type="button" className="color-trigger" role="combobox"
        aria-labelledby="workspace-color-label" aria-expanded={open} aria-controls="workspace-color-options"
        aria-activedescendant={open ? `workspace-color-${active}` : undefined}
        onKeyDown={onKeyDown} onClick={() => { setActive(selected); setOpen((value) => !value); }}>
        <span className={`color-swatch ${selected}`} aria-hidden="true" />
        <span>{colorNames[selected]}</span><ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && <div ref={optionsRef} popover="manual" className="color-options" id="workspace-color-options" role="listbox" aria-labelledby="workspace-color-label">
        {colors.map((color) => <div key={color} id={`workspace-color-${color}`} role="option"
          aria-selected={color === selected} className={`color-option${color === active ? " is-active" : ""}`}
          onMouseDown={(event) => event.preventDefault()} onClick={() => select(color)}>
          <span className={`color-swatch ${color}`} aria-hidden="true" /><span>{colorNames[color]}</span>
        </div>)}
      </div>}
    </div>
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
  | { kind: "shortcut"; workspaceId: string; item?: Shortcut }
  | { kind: "app"; config?: AppConfig }
  | { kind: "delete"; id: string }
  | { kind: "settings" }
  | { kind: "logs"; name: string; text: string };
function searchSite(url?: string) {
  if (!url) return "";
  try { return new URL(url).hostname || url; } catch { return url; }
}
function SearchPanel({ view, query, onOpenPage, onOpenHistory }: {
  view: View;
  query: string;
  onOpenPage: (workspaceId: string, tabId?: number, shortcutId?: string) => void;
  onOpenHistory: (url: string) => void;
}) {
  const [history, setHistory] = useState<chrome.history.HistoryItem[]>([]);
  const [historyError, setHistoryError] = useState("");
  const [searchedHistory, setSearchedHistory] = useState("");
  const term = query.trim().toLocaleLowerCase();
  useEffect(() => {
    let cancelled = false;
    if (!extension || !term) return;
    const timer = setTimeout(() => {
      void chrome.history.search({ text: query.trim(), startTime: 0, maxResults: 50 }).then((items) => {
        if (!cancelled) { setHistory(items.filter((item) => item.url)); setHistoryError(""); setSearchedHistory(query); }
      }).catch(() => { if (!cancelled) { setHistory([]); setHistoryError("无法读取浏览历史"); setSearchedHistory(query); } });
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, term]);
  const pages = term ? view.config.workspaces.flatMap((workspace) =>
    pageRows(view.tabs.filter((tab) => tab.workspaceId === workspace.id), view.config.shortcuts.filter((item) => item.workspaceId === workspace.id))
      .filter(({ tab, shortcut }) => [shortcut?.name, shortcut?.url, tab?.title, tab?.url].some((value) => value?.toLocaleLowerCase().includes(term)))
      .map((row) => ({ ...row, workspace })),
  ) : [];
  return <section className="search-menu" aria-label="搜索结果">
    {term ? <div className="search-results">
      <div className="search-group">
      <h2><File size={14} aria-hidden="true" />工作区页面</h2>
      {pages.length ? pages.map(({ tab, shortcut, workspace }) => <button className="search-result" key={`${workspace.id}:${shortcut?.id ?? tab?.id}`} onClick={() => onOpenPage(workspace.id, tab?.id, shortcut?.id)}>
        <TabIcon src={tab?.favicon} pageUrl={shortcut?.url || tab?.url} />
        <span className="search-result-text"><span>{shortcut?.name || tab?.title || tab?.url}</span><small>{workspace.name} · {searchSite(shortcut?.url || tab?.url)}</small></span>
      </button>) : <p className="search-empty">无匹配页面</p>}
      </div>
      <div className="search-group">
      <h2><History size={14} aria-hidden="true" />浏览历史</h2>
      {!extension ? <p className="search-empty">预览模式无法读取浏览历史</p> : searchedHistory !== query ? <p className="search-empty" role="status">正在搜索…</p> : historyError ? <p className="search-empty">{historyError}</p> : history.length ? history.map((item) => <button className="search-result" key={item.id} onClick={() => onOpenHistory(item.url!)}>
        <span className="search-result-text"><span>{item.title || item.url}</span><small>{searchSite(item.url)}</small></span>
      </button>) : <p className="search-empty">无匹配记录</p>}
      </div>
    </div> : <p className="search-empty search-hint">输入名称或网址，搜索工作区页面和浏览历史</p>}
  </section>;
}
export default function App() {
  const [view, setView] = useState<View>();
  const [showApps, setShowApps] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [grouped, setGrouped] = useState(() => localStorage.getItem("workspace-view") === "grouped");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [appsCollapsed, setAppsCollapsed] = useState(false);
  const [draggingWorkspace, setDraggingWorkspace] = useState<string>();
  const [draggingShortcut, setDraggingShortcut] = useState<{ id: string; workspaceId: string }>();
  const [shortcutDrop, setShortcutDrop] = useState<{ id: string; after: boolean }>();
  const [dropPosition, setDropPosition] = useState<{ id: string; after: boolean }>();
  const previousActive = useRef<string | undefined>(undefined);
  const workspaceListRef = useRef<HTMLDivElement>(null);
  const workspaceNavRef = useRef<HTMLElement>(null);
  const [workspaceOutline, setWorkspaceOutline] = useState("");
  const [workspaceOverflow, setWorkspaceOverflow] = useState({ left: false, right: false });
  const updateWorkspaceOverflow = useCallback(() => {
    const list = workspaceListRef.current;
    if (!list) return;
    setWorkspaceOverflow({
      left: list.scrollLeft > 1,
      right: list.scrollLeft + list.clientWidth < list.scrollWidth - 1,
    });
    const nav = workspaceNavRef.current;
    if (!nav) return;
    const bounds = nav.getBoundingClientRect();
    const bottom = bounds.height - 1;
    const active = list.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    const baseline = `M 0 ${bottom} H ${bounds.width}`;
    if (!active) {
      setWorkspaceOutline(baseline);
      return;
    }
    const tab = active.getBoundingClientRect();
    const viewport = list.getBoundingClientRect();
    if (tab.right <= viewport.left || tab.left >= viewport.right) {
      setWorkspaceOutline(baseline);
      return;
    }
    const left = Math.max(tab.left, viewport.left) - bounds.left + 1;
    const right = Math.min(tab.right, viewport.right) - bounds.left - 1;
    const top = tab.top - bounds.top + 1;
    const radius = Math.max(0, Math.min(10, (right - left) / 4, (bottom - top) / 2));
    // One open path: every arc meets its adjoining straight line tangentially.
    setWorkspaceOutline([
      `M 0 ${bottom} H ${left - radius}`,
      `A ${radius} ${radius} 0 0 0 ${left} ${bottom - radius}`,
      `V ${top + radius} A ${radius} ${radius} 0 0 1 ${left + radius} ${top}`,
      `H ${right - radius} A ${radius} ${radius} 0 0 1 ${right} ${top + radius}`,
      `V ${bottom - radius} A ${radius} ${radius} 0 0 0 ${right + radius} ${bottom}`,
      `H ${bounds.width}`,
    ].join(" "));
  }, []);
  useLayoutEffect(() => {
    const list = workspaceListRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (active) {
      const listRect = list.getBoundingClientRect();
      const activeRect = active.getBoundingClientRect();
      if (activeRect.left < listRect.left) list.scrollLeft += activeRect.left - listRect.left;
      else if (activeRect.right > listRect.right) list.scrollLeft += activeRect.right - listRect.right;
    }
    updateWorkspaceOverflow();
    const observer = new ResizeObserver(updateWorkspaceOverflow);
    observer.observe(list);
    if (workspaceNavRef.current) observer.observe(workspaceNavRef.current);
    list.querySelectorAll("button").forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [view?.activeId, view?.config.workspaces.length, showApps, grouped, updateWorkspaceOverflow]);
  const [workspaceContextMenu, setWorkspaceContextMenu] = useState<{ id: string; x: number; y: number }>();
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const contextTriggerRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const menu = contextMenuRef.current;
    if (!workspaceContextMenu || !menu) return;
    const margin = 8;
    menu.style.left = `${Math.max(margin, Math.min(workspaceContextMenu.x, window.innerWidth - menu.offsetWidth - margin))}px`;
    menu.style.top = `${Math.max(margin, Math.min(workspaceContextMenu.y, window.innerHeight - menu.offsetHeight - margin))}px`;
  }, [workspaceContextMenu]);
  useEffect(() => {
    if (!workspaceContextMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) setWorkspaceContextMenu(undefined);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setWorkspaceContextMenu(undefined);
        contextTriggerRef.current?.focus();
        event.preventDefault();
      }
    };
    const close = () => setWorkspaceContextMenu(undefined);
    const closeOutside = (event: Event) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", escape);
    document.addEventListener("scroll", closeOutside, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("scroll", closeOutside, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [workspaceContextMenu]);
  const [iconRevisions, setIconRevisions] = useState<Record<string, number>>({});
  const [addMenuOpen, setAddMenuOpen] = useState<string>();
  useEffect(() => {
    if (!addMenuOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!(event.target as Element).closest(".add-menu")) setAddMenuOpen(undefined);
    };
    const focusOutside = (event: FocusEvent) => {
      if (!(event.target as Element).closest(".add-menu")) setAddMenuOpen(undefined);
    };
    const blur = () => setAddMenuOpen(undefined);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAddMenuOpen(undefined);
        document.querySelector<HTMLButtonElement>(".add-row[aria-expanded='true']")?.focus();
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
  useEffect(() => {
    const id = view?.activeId;
    if (id && previousActive.current !== id) {
      previousActive.current = id;
      setCollapsed((items) => items.filter((item) => item !== id));
    }
  }, [view?.activeId]);
  if (!view)
    return (
      <div className="boot" role="status">
        {error || "加载中…"}
        {error && <button onClick={() => void refresh()}>重试</button>}
      </div>
    );
  const workspace = view.config.workspaces.find((w) => w.id === view.activeId)!;
  const activeTab = view.tabs.find((t) => t.active);
  const isAppActive = Boolean(activeTab?.appId);
  const currentWorkspaceId = isAppActive ? undefined : (activeTab?.workspaceId ?? workspace?.id);
  const workspaceMenuItems = (workspace: Workspace) => (
            <>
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
                {grouped ? "上移" : "向前移动"}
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
                {grouped ? "下移" : "向后移动"}
              </button>
              <button
                className="danger"
                disabled={view.config.workspaces.length === 1}
                onClick={() => setEditor({ kind: "delete", id: workspace.id })}
              >
                删除工作区
              </button>
            </>
  );
  const workspaceMenu = (workspace: Workspace) => (
    <details className="menu">
      <summary aria-label="工作区操作" title="工作区操作"><Icon name="more" /></summary>
      <div className="menu-content">{workspaceMenuItems(workspace)}</div>
    </details>
  );
  const renderWorkspace = (workspace: Workspace, heading = true) => {
    const tabs = view.tabs.filter((t) => t.workspaceId === workspace.id);
    const shortcuts = view.config.shortcuts.filter((s) => s.workspaceId === workspace.id);
    return <>
        {heading && <div className="section-heading">
          <h1>{workspace.name}</h1>
          {workspaceMenu(workspace)}
        </div>
        }
        <section aria-label="标签页" className="tabs">
          <ul>
            {pageRows(tabs, shortcuts).map(({ tab: t, shortcut: pinned }) => (
              <li
                className={`row ${t?.active ? "active" : ""}${pinned && shortcutDrop?.id === pinned.id ? (shortcutDrop.after ? " shortcut-drop-after" : " shortcut-drop-before") : ""}`}
                key={pinned ? `pinned:${pinned.id}` : `tab:${t!.id}`}
                draggable={Boolean(t || pinned)}
                onDragStart={(e) => {
                  if (t) e.dataTransfer.setData("tab", String(t.id));
                  if (pinned) {
                    e.dataTransfer.setData("shortcut", pinned.id);
                    setDraggingShortcut({ id: pinned.id, workspaceId: workspace.id });
                  }
                  e.dataTransfer.setData("sourceWorkspace", workspace.id);
                }}
                onDragEnd={() => { setDraggingShortcut(undefined); setShortcutDrop(undefined); }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (pinned && draggingShortcut && draggingShortcut.id !== pinned.id && draggingShortcut.workspaceId === workspace.id) {
                    e.stopPropagation();
                    const bounds = e.currentTarget.getBoundingClientRect();
                    const after = e.clientY > bounds.top + bounds.height / 2;
                    setShortcutDrop((old) => old?.id === pinned.id && old.after === after ? old : { id: pinned.id, after });
                  }
                }}
                onDragLeave={() => { if (pinned) setShortcutDrop((old) => old?.id === pinned.id ? undefined : old); }}
                onDrop={(e) => {
                  const shortcutId = e.dataTransfer.getData("shortcut");
                  setShortcutDrop(undefined);
                  if (shortcutId) {
                    e.stopPropagation();
                    if (pinned && shortcutId !== pinned.id && e.dataTransfer.getData("sourceWorkspace") === workspace.id) {
                      const bounds = e.currentTarget.getBoundingClientRect();
                      void act({ type: "SHORTCUT_MOVE", workspaceId: workspace.id, id: shortcutId, targetId: pinned.id, after: e.clientY > bounds.top + bounds.height / 2 });
                    }
                    return;
                  }
                  const source = Number(e.dataTransfer.getData("tab"));
                  if (t && source && source !== t.id && e.dataTransfer.getData("sourceWorkspace") === workspace.id) {
                    e.stopPropagation();
                    void act({
                      type: "TAB_MOVE",
                      tabId: source,
                      index: view.tabs.findIndex((tab) => tab.id === t.id),
                    });
                  }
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
                  <span className={`row-icon${pinned && !t ? " is-closed" : ""}`}>
                  <TabIcon
                    key={`${t?.id ?? "closed"}:${iconRevisions[pinned?.url || t?.url || ""] || 0}`}
                    src={t?.favicon}
                    pageUrl={pinned?.url}
                    fallbackSrc={pinned && view.iconSources[`page:${pinned.id}`]?.pageUrl === pinned.url
                      ? view.iconSources[`page:${pinned.id}`].iconUrl : undefined}
                    revision={iconRevisions[pinned?.url || ""]}
                  />
                  </span>
                  <span>{pinned?.name || t?.title}</span>
                  {t?.loading && (
                    <span
                      className="loading-dot"
                      role="img"
                      aria-label="加载中"
                    />
                  )}
                </button>
                <div className="row-tools">
                  {pinned && <Tool className="row-edit" label={`编辑 ${pinned.name}`} icon="edit" onClick={() => setEditor({ kind: "shortcut", workspaceId: workspace.id, item: pinned })} />}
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
                            移动到 <span className="workspace-chip" data-color={w.color}>{w.name}</span>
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
                  </>}
                  <Tool
                    className={`pin-tool ${pinned ? "is-pinned" : ""}`}
                    label={pinned ? `取消固定 ${pinned.name}` : `固定 ${t?.title}`}
                    icon="pin"
                    onClick={() => {
                      if (pinned) void act({ type: "SHORTCUT_REMOVE", id: pinned.id });
                      else if (t) void act({ type: "SHORTCUT_SAVE", workspaceId: workspace.id, name: t.title, url: t.url });
                    }}
                  />
                  {t && <Tool
                    className="row-close"
                    label={`关闭 ${t.title}`}
                    icon="close"
                    onClick={() =>
                      void act({ type: "TAB_REMOVE", tabId: t.id, close: true })
                    }
                  />}
                </div>
              </li>
            ))}
          </ul>
          <div className="add-menu">
            <button className="add-row" type="button"
              aria-expanded={addMenuOpen === workspace.id}
              aria-controls={`add-page-menu-${workspace.id}`}
              onClick={() => setAddMenuOpen((open) => open === workspace.id ? undefined : workspace.id)}>
              <Icon name="plus" size={14} /><span>添加页面</span>
            </button>
            {addMenuOpen === workspace.id && (
              <div className="add-menu-content" id={`add-page-menu-${workspace.id}`}>
                <button onClick={() => { setAddMenuOpen(undefined); void act({ type: "TAB_CREATE_BLANK", workspaceId: workspace.id }); }}>添加空白页</button>
                <button onClick={() => { setAddMenuOpen(undefined); void act({ type: "TAB_ADD", workspaceId: workspace.id }); }}>添加当前标签</button>
                <button onClick={() => { setAddMenuOpen(undefined); setEditor({ kind: "shortcut", workspaceId: workspace.id }); }}>添加网址</button>
                {view.tabs.filter((t) => t.groupId === -1 && !t.pinned && !t.appId).map((t) => (
                  <button title={t.url} key={t.id} onClick={() => {
                    setAddMenuOpen(undefined);
                    void act({ type: "TAB_ADD", workspaceId: workspace.id, tabId: t.id });
                  }}><TabIcon src={t.favicon} /><span>{t.title}</span></button>
                ))}
              </div>
            )}
          </div>
        </section>
    </>;
  };
  const renderApps = (heading = true) => (<section className="local-apps">
          {heading && <div className="section-heading">
            <h2>本地应用</h2>
            <Tool
              label="添加本地应用"
              icon="plus"
              onClick={() => {
                void loadApps();
                setEditor({ kind: "app" });
              }}
            />
          </div>}
          {apps.length === 0 && !hostError && <p className="muted">暂无本地应用，点击右上角添加。</p>}
          {hostRecovery}
          {apps.map((app) => {
            const tab = view.tabs.find((item) => item.appId === app.appId);
            return <div className={`row ${tab?.active ? "active" : ""}`} key={app.appId}>
              <button
                className="row-main"
                title={
                  app.error || `${statusNames[starting.includes(app.appId) ? "starting" : app.status]}${app.previewUrl ? ` · ${app.previewUrl}` : " · 启动后识别地址"}`
                }
                disabled={starting.includes(app.appId)}
                onClick={() => {
                  if (tab && app.status === "ready" && sameOrigin(tab.url, app.previewUrl)) void act({ type: "TAB_FOCUS", tabId: tab.id });
                  else void appAction(app, "APP_START");
                }}
              >
                <span className={`row-icon${!tab ? " is-closed" : ""}`}><TabIcon
                  key={`${tab?.id ?? "closed"}:${iconRevisions[tab?.url || app.previewUrl] || 0}`}
                  src={tab?.favicon}
                  pageUrl={app.previewUrl || tab?.url}
                  storedImage={sameOrigin(view.iconSources[`app:${app.appId}`]?.pageUrl, app.previewUrl)
                    ? view.iconSources[`app:${app.appId}`].image : undefined}
                  fallbackSrc={sameOrigin(view.iconSources[`app:${app.appId}`]?.pageUrl, app.previewUrl)
                    ? view.iconSources[`app:${app.appId}`].iconUrl : undefined}
                  revision={iconRevisions[app.previewUrl]}
                /></span>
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
        </section>);
  const close = () => setEditor(undefined);
  const editorWorkspace = view.config.workspaces.find((w) =>
    (editor?.kind === "workspace" || editor?.kind === "delete") && w.id === editor.id,
  ) || workspace;
  const text = (data: FormData, key: string) => String(data.get(key) || "");
  const hostRecovery = hostError && (
    <div className="error" role="alert">
      <p>{hostError}</p>
      <button onClick={() => void loadApps()}>重新连接</button>
      <details>
        <summary>安装本地组件</summary>
        <code className="install-command">{String.raw`powershell -ExecutionPolicy Bypass -File "D:\Project\workspace-extension\installers\windows\install.ps1" -ExtensionId ${extension ? chrome.runtime.id : "扩展ID"}`}</code>
        <button onClick={() => void navigator.clipboard.writeText(
          String.raw`powershell -ExecutionPolicy Bypass -File "D:\Project\workspace-extension\installers\windows\install.ps1" -ExtensionId ${extension ? chrome.runtime.id : ""}`,
        )}>复制安装命令</button>
      </details>
    </div>
  );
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
    <div className="panel" data-active-color={workspace?.color || "blue"} data-apps-view={grouped ? view.tabs.some((tab) => tab.active && Boolean(tab.appId)) : showApps}>
      {workspaceContextMenu && (() => {
        const target = view.config.workspaces.find((item) => item.id === workspaceContextMenu.id);
        return target && <div ref={contextMenuRef} className="menu-content workspace-context-menu"
          onClick={(event) => { if ((event.target as Element).closest("button")) setWorkspaceContextMenu(undefined); }}>
          {workspaceMenuItems(target)}
        </div>;
      })()}
      {!grouped && <nav className="workspace-switcher" aria-label="工作区" ref={workspaceNavRef}>
        <svg className="workspace-outline" aria-hidden="true"><path d={workspaceOutline} /></svg>
        <div className={`workspace-list-wrap${workspaceOverflow.left ? " overflow-left" : ""}${workspaceOverflow.right ? " overflow-right" : ""}`}>
        <div className="workspace-list" ref={workspaceListRef} onScroll={updateWorkspaceOverflow}>
        {view.config.workspaces.map((w) => (
          <button
            key={w.id}
            aria-pressed={!showApps && w.id === workspace.id}
            data-color={w.color}
            title={w.name}
            draggable
            onContextMenu={(event) => {
              event.preventDefault();
              contextTriggerRef.current = event.currentTarget;
              setWorkspaceContextMenu({ id: w.id, x: event.clientX, y: event.clientY });
            }}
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
        </div>
        </div>
        <button
          className="add-ws-btn"
          type="button"
          title="新建工作区"
          aria-label="新建工作区"
          onClick={() => setEditor({ kind: "workspace" })}
        >
          <Icon name="plus" size={17} strokeWidth={2.4} />
        </button>
        <button
          className="local-apps-pill"
          type="button"
          aria-pressed={showApps}
          onClick={() => { setShowApps(true); void loadApps(); }}
        >
          <Icon name="grid" size={13} />
          <span>本地应用</span>
        </button>
      </nav>}
      <main>
        {grouped ? <div className="grouped-view">
          <section className={`workspace-group group-apps${isAppActive ? " is-current" : ""}`}>
            <div className="group-heading">
              <button className="group-toggle" aria-expanded={!appsCollapsed} onClick={() => setAppsCollapsed((value) => !value)}>
                {appsCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
                <span className="workspace-tag"><LayoutGrid size={14} /><span>本地应用</span></span>
              </button>
              <Tool label="添加本地应用" icon="plus" onClick={() => { void loadApps(); setEditor({ kind: "app" }); }} />
            </div>
            {!appsCollapsed && <div className="group-content">{renderApps(false)}</div>}
          </section>
          {view.config.workspaces.map((item) => {
            const isOpen = !collapsed.includes(item.id);
            const isCurrent = item.id === currentWorkspaceId;
            return <section className={`workspace-group ws-${item.color}${isCurrent ? " is-current" : ""}${dropPosition?.id === item.id ? (dropPosition.after ? " drop-after" : " drop-before") : ""}`} data-color={item.color} key={item.id}
              onDragOver={(event) => {
                event.preventDefault();
                if (draggingWorkspace && draggingWorkspace !== item.id) {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const after = event.clientY > rect.top + rect.height / 2;
                  setDropPosition((old) => old?.id === item.id && old.after === after ? old : { id: item.id, after });
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDropPosition(undefined);
                const from = event.dataTransfer.getData("workspace");
                const tabId = event.dataTransfer.getData("tab");
                const source = event.dataTransfer.getData("sourceWorkspace");
                if (from && from !== item.id) {
                  const ids = view.config.workspaces.map((w) => w.id).filter((id) => id !== from);
                  const rect = event.currentTarget.getBoundingClientRect();
                  ids.splice(ids.indexOf(item.id) + (event.clientY > rect.top + rect.height / 2 ? 1 : 0), 0, from);
                  void act({ type: "WORKSPACE_REORDER", ids });
                } else if (tabId && source && source !== item.id) {
                  void act({ type: "TAB_MOVE_WORKSPACE", workspaceId: item.id, sourceWorkspaceId: source, tabId: Number(tabId) });
                }
              }}>
              <div className="group-heading" draggable onDragStart={(event) => { event.dataTransfer.setData("workspace", item.id); setDraggingWorkspace(item.id); }} onDragEnd={() => { setDraggingWorkspace(undefined); setDropPosition(undefined); }}>
                <button className="group-toggle" aria-expanded={isOpen} onClick={() => setCollapsed((items) => isOpen ? [...items, item.id] : items.filter((id) => id !== item.id))}>
                  {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span className="workspace-tag"><span>{item.name}</span></span>
                </button>
                {workspaceMenu(item)}
              </div>
              {isOpen && <div className="group-content">{renderWorkspace(item, false)}</div>}
            </section>;
          })}
          <button className="add-row new-workspace" onClick={() => setEditor({ kind: "workspace" })}><Plus size={14} /><span>新建工作区</span></button>
        </div> : <>
          {!showApps && renderWorkspace(workspace)}
          {showApps && renderApps()}
        </>}



        {error && !editor && (
          <div className="error" role="alert">
            <span>{error}</span>
            <Tool label="关闭错误" icon="close" onClick={() => setError("")} />
          </div>
        )}
      </main>
      <footer className="panel-footer">
        {searchQuery.trim() && <SearchPanel view={view} query={searchQuery} onOpenPage={(workspaceId, tabId, shortcutId) => {
          void (async () => {
            const opened = tabId !== undefined
              ? await act({ type: "WORKSPACE_ACTIVATE", id: workspaceId }) && await act({ type: "TAB_FOCUS", tabId })
              : shortcutId ? await act({ type: "SHORTCUT_OPEN", id: shortcutId }) : false;
            if (opened) { setShowApps(false); setSearchQuery(""); }
          })();
        }} onOpenHistory={(url) => {
          if (!extension) return;
          void chrome.tabs.create({ windowId: view.windowId, url }).then(() => setSearchQuery("")).catch((e: Error) => setError(e.message));
        }} />}
        {!extension && <span className="preview-badge">预览</span>}
        <button className="view-switch" onClick={() => setGrouped((value) => {
          localStorage.setItem("workspace-view", value ? "focus" : "grouped");
          return !value;
        })} title={grouped ? "切换到标签视图" : "切换到列表视图"}>
          {grouped ? <AppWindow size={15} /> : <List size={15} />}
          <span>{grouped ? "标签视图" : "列表视图"}</span>
        </button>

        <div className="search-input-row" onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); setSearchQuery(""); }
        }}>
          <Search size={15} aria-hidden="true" />
          <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="搜索页面和历史记录" aria-label="搜索页面和历史记录" />
          {searchQuery && <Tool label="清除搜索" icon="close" onClick={() => setSearchQuery("")} />}
        </div>
        <Tool
          label="设置"
          icon="settings"
          onClick={() => setEditor({ kind: "settings" })}
        />
      </footer>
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
                  defaultValue={editor.id ? editorWorkspace.name : ""}
                />
              </label>
              <ColorPicker initialColor={editor.id ? editorWorkspace.color : "blue"} />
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
                  workspaceId: editor.workspaceId,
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
                  id: editor.id,
                  closeTabs: data.get("closeTabs") === "on",
                }))
              }
            >
              <p>删除“{editorWorkspace.name}”？</p>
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
              <div className="settings-section">
              <h3>工作区</h3>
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
              </div>
              <div className="settings-section">
                <h3>配置备份</h3>
                <p>导出或导入工作区与固定页面。</p>
              <div className="settings-actions">
                <button onClick={download}>导出配置</button>
                <label className="file-button">
                  <span>导入配置</span>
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
              </div>
              <div className="settings-section">
              <h3>快捷键</h3>
              <p>在浏览器中设置工作区切换快捷键。</p>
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
              </div>
            </div>
          )}
          {editor.kind === "logs" && (
            <pre className="logs">{editor.text || "暂无日志"}</pre>
          )}
          {editor.kind === "app" && (
            <>
              {hostError ? (
                hostRecovery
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
  const [directory, setDirectory] = useState(config?.workingDirectory || "");
  const [picking, setPicking] = useState(false);
  const [parseError, setParseError] = useState("");
  const templates: Record<
    string,
    { executable: string; args: string; url: string }
  > = {
    vite: {
      executable: "npm.cmd",
      args: '["run","dev","--","--host","127.0.0.1","--port","5173","--strictPort"]',
      url: "http://127.0.0.1:5173",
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
      <div className="directory-group">
        <label htmlFor="app-directory">项目目录</label>
        <div className="directory-field">
        <input id="app-directory" name="directory" required placeholder="D:\Projects\my-app" value={directory} onChange={(e) => setDirectory(e.target.value)} />
        <button type="button" disabled={picking} onClick={async () => {
          setPicking(true);
          setParseError("");
          try {
            const result = await send<{ path: string }>({ type: "NATIVE", method: "PICK_DIRECTORY" });
            if (result.path) setDirectory(result.path);
          } catch (e) {
            setParseError((e as Error).message);
          } finally {
            setPicking(false);
          }
        }}>{picking ? "选择中…" : "浏览…"}</button>
        </div>
      </div>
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
      <p className="muted">同时运行的应用请使用不同的访问地址端口，并与启动参数保持一致。包含前后端的项目还需分别配置端口。</p>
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
        <button className="primary" disabled={busy}>
          保存
        </button>
      </div>
      {parseError && (
        <p className="error" role="alert">
          {parseError}
        </p>
      )}
    </form>
  );
}
