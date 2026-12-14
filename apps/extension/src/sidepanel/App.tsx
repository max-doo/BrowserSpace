import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { AppWindow, ChevronDown, ChevronRight, LayoutGrid, List, Plus, Search } from "lucide-react";
import {
  colors,
  pickRandomColor,
  sortTabsByRecentlyOpened,
  type Action,
  type AppConfig,
  type AppInfo,
  type Color,
  type Config,
  type Language,
  type Shortcut,
  type View,
  type Workspace,
} from "../../../../packages/contracts/workspace";
import { parsePageKey } from "../../../../packages/contracts/page-order";
import {
  resolveLanguage,
  t as translate,
  type TranslationKey,
} from "../i18n";
import { I18nProvider, useI18n } from "../i18n/context";
import { extension, send } from "../infra/client";
import { AppEditor } from "./AppEditor";
import { BookmarkDialog, BookmarkFolderWarning } from "./BookmarkDialog";
import { BookmarkOpenList } from "./BookmarkOpenList";
import { BookmarkWorkspaceRestore } from "./BookmarkWorkspaceRestore";
import { ContextMenu } from "./ContextMenu";
import { Icon, type IconName, sameOrigin, TabIcon } from "./icons";
import { SearchPanel } from "./SearchPanel";
import { Toast, type ToastData } from "./Toast";
import { WorkspaceDock, type DockMenuItem } from "./WorkspaceDock";
import { workspaceRows } from "./page-rows";
import {
  computeSmartCollapse,
  expandActiveWorkspace,
  toggleWorkspaceCollapse,
} from "./workspace-collapse";
import "./style.css";
import "./workspace-dock.css";

const statusKeyMap: Record<string, TranslationKey> = {
  stopped: "status_stopped",
  starting: "status_starting",
  ready: "status_ready",
  failed: "status_failed",
  port_conflict: "status_port_conflict",
};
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
// 工作区名称统一渲染成带颜色的标签，移动到/添加到某工作区时与 Dock 菜单保持一致。
function WorkspaceChip({ workspace }: { workspace: Workspace }) {
  return <span className="workspace-chip" data-color={workspace.color}>{workspace.name}</span>;
}
function ColorPicker({ initialColor }: { initialColor: Color }) {
  const { t } = useI18n();
  const colorNames: Record<Color, string> = {
    blue: t("color_blue"), green: t("color_green"), orange: t("color_orange"), purple: t("color_purple"), pink: t("color_pink"),
    cyan: t("color_cyan"), red: t("color_red"), yellow: t("color_yellow"), grey: t("color_grey"),
  };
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
      <span id="workspace-color-label">{t("color_label")}</span>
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
  const { t } = useI18n();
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
        <Tool label={t("close")} icon="close" onClick={close} />
      </div>
      {children}
    </dialog>
  );
}

function openPrivacyPolicy() {
  if (extension) {
    void chrome.tabs.create({ url: chrome.runtime.getURL("privacy.html") });
    return;
  }
  window.open("privacy.html", "_blank", "noopener,noreferrer");
}

const LOCAL_HOST_DOWNLOAD_URL =
  "https://github.com/max-doo/BrowserSpace/releases/latest/download/BrowserSpace-LocalHost-windows-x64-setup.exe";

function openLocalHostDownload() {
  if (extension) {
    void chrome.tabs.create({ url: LOCAL_HOST_DOWNLOAD_URL });
    return;
  }
  window.open(LOCAL_HOST_DOWNLOAD_URL, "_blank", "noopener,noreferrer");
}

function PrivacyGate({ onStart }: { onStart: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="privacy-gate"
      aria-labelledby="privacy-gate-title"
      onCancel={(event) => event.preventDefault()}
    >
      <h2 id="privacy-gate-title">{t("privacyNoticeTitle")}</h2>
      <p>{t("privacyNoticeIntro")}</p>
      <p>{t("privacyNoticeHistory")}</p>
      <p>{t("privacyNoticeStorage")}</p>
      <p>{t("privacyNoticeNative")}</p>
      <button type="button" className="privacy-policy-link" onClick={openPrivacyPolicy}>
        {t("viewPrivacyPolicy")}
      </button>
      <p className="muted">{t("privacyNoticeConsent")}</p>
      <button type="button" className="primary" autoFocus onClick={onStart}>
        {t("privacyNoticeStart")}
      </button>
    </dialog>
  );
}

type Editor =
  | { kind: "workspace"; id?: string }
  | { kind: "shortcut"; workspaceId: string; item?: Shortcut }
  | { kind: "bookmarkImport"; workspaceId: string }
  | { kind: "bookmarkWorkspaceRestore" }
  | { kind: "openBookmarks"; workspaceId: string }
  | { kind: "app"; config?: AppConfig; workspaceId?: string }
  | { kind: "delete"; id: string }
  | { kind: "settings" }
  | { kind: "logs"; name: string; text: string };
// 行菜单、Dock 菜单与工作区菜单共用同一个浮层菜单目标。
type ContextMenuTarget =
  | { kind: "workspace"; id: string }
  | { kind: "dockAdd"; workspaceId: string }
  | { kind: "dock"; item: DockMenuItem }
  | { kind: "app"; app: AppInfo; workspaceId?: string; tabId?: number };
export default function App() {
  const [view, setView] = useState<View>();
  const lang = resolveLanguage(view?.config.settings.language);
  const t = useCallback((key: TranslationKey, params?: Record<string, string | number>) => translate(lang, key, params), [lang]);
  const [showApps, setShowApps] = useState(false);
  const [privacyAcked, setPrivacyAcked] = useState(
    () => localStorage.getItem("browserspace-privacy-ack-v1") === "1" || localStorage.getItem("tabspace-privacy-ack-v1") === "1",
  );
  const acknowledgePrivacy = useCallback(() => {
    localStorage.setItem("browserspace-privacy-ack-v1", "1");
    setPrivacyAcked(true);
  }, []);
  const [searchQuery, setSearchQuery] = useState("");
  const [grouped, setGrouped] = useState(() => localStorage.getItem("workspace-view") === "grouped");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [appsCollapsed, setAppsCollapsed] = useState(false);
  const initialCollapseApplied = useRef(false);
  const [draggingWorkspace, setDraggingWorkspace] = useState<string>();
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
    // Reordering moves tabs without resizing them, so ResizeObserver alone misses it.
    updateWorkspaceOverflow();
    const observer = new ResizeObserver(updateWorkspaceOverflow);
    observer.observe(list);
    if (workspaceNavRef.current) observer.observe(workspaceNavRef.current);
    list.querySelectorAll("button").forEach((button) => observer.observe(button));
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? list.clientWidth : 1;
      const previous = list.scrollLeft;
      list.scrollLeft += event.deltaY * scale;
      if (list.scrollLeft !== previous) event.preventDefault();
    };
    list.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      list.removeEventListener("wheel", onWheel);
    };
  }, [view?.activeId, view?.config.workspaces, showApps, grouped, updateWorkspaceOverflow]);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    target: ContextMenuTarget;
    keyboardTrigger?: HTMLButtonElement;
  }>();
  const showContextMenu = (target: ContextMenuTarget, anchor: { x: number; y: number; keyboardTrigger?: HTMLButtonElement }) => {
    document.querySelectorAll<HTMLDetailsElement>("details.menu[open]").forEach((menu) => { menu.open = false; });
    setContextMenu({ target, ...anchor });
  };
  const openContextMenu = (event: ReactMouseEvent<HTMLElement>, target: ContextMenuTarget) => {
    event.preventDefault();
    showContextMenu(target, { x: event.clientX, y: event.clientY });
  };
  const closeContextMenu = () => setContextMenu(undefined);
  const [toast, setToast] = useState<ToastData | null>(null);
  const showToast = useCallback((data: Omit<ToastData, "id">) => {
    setToast({ id: crypto.randomUUID(), ...data });
  }, []);
  const closeToast = useCallback(() => {
    setToast(null);
  }, []);
  const [showHiddenMenu, setShowHiddenMenu] = useState(false);
  const hiddenMenuRef = useRef<HTMLDivElement>(null);
  const hiddenTriggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!showHiddenMenu) return;
    const dismiss = (event: PointerEvent) => {
      if (
        !hiddenMenuRef.current?.contains(event.target as Node) &&
        !hiddenTriggerRef.current?.contains(event.target as Node)
      ) {
        setShowHiddenMenu(false);
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowHiddenMenu(false);
        hiddenTriggerRef.current?.focus();
        event.preventDefault();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [showHiddenMenu]);
  const [iconRevisions, setIconRevisions] = useState<Record<string, number>>({});
  const [addMenuOpen, setAddMenuOpen] = useState<string>();
  const [addMenuSelected, setAddMenuSelected] = useState<number[]>([]);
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
  const [panelError, setPanelError] = useState<{
    message: string;
    app?: Pick<AppInfo, "appId" | "displayName">;
  }>();
  const setError = useCallback((message: string) => {
    setPanelError(message ? { message } : undefined);
  }, []);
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
  }, [setError]);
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
  async function showAppLogs(app: Pick<AppInfo, "appId" | "displayName">) {
    try {
      const log = await send<{ text: string }>({
        type: "NATIVE",
        method: "APP_LOGS",
        appId: app.appId,
      });
      setEditor({ kind: "logs", name: app.displayName, text: log.text });
    } catch (e) {
      setPanelError({ message: (e as Error).message, app });
    }
  }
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
  async function bookmarkAction(action: Action): Promise<View | undefined> {
    setBusy(true); setError(""); setFormError("");
    try { const next = await send<View>(action); setView(next); return next; }
    catch (e) { const message = (e as Error).message; setError(message); setFormError(message); return undefined; }
    finally { setBusy(false); }
  }
  const removeShortcutWithUndo = (shortcut: Shortcut, tabId?: number) => {
    void act({ type: "SHORTCUT_REMOVE", id: shortcut.id });
    showToast({
      message: t("shortcutRemoved"),
      actionLabel: t("undo"),
      onAction: async () => {
        await act({
          type: "SHORTCUT_SAVE",
          workspaceId: shortcut.workspaceId,
          name: shortcut.name,
          url: shortcut.url,
          tabId,
        });
        showToast({
          message: t("shortcutRestored"),
          duration: 2500,
        });
      },
      duration: 5000,
    });
  };
  async function appAction(app: AppInfo, method: "APP_START" | "APP_STOP", workspaceId?: string) {
    if (starting.includes(app.appId) || !view) return;
    setStarting((prev) => [...prev, app.appId]);
    setError("");
    try {
      // 只有从工作区（Dock）启动时才带工作区并放进该组；全局应用列表启动不得隐式新增工作区关联。
      await send({
        type: "NATIVE",
        method,
        appId: app.appId,
        ...(method === "APP_START" && workspaceId ? { workspaceId, openInWorkspace: true } : {}),
      });
      await loadApps();
      await refresh();
    } catch (e) {
      setPanelError({
        message: (e as Error).message,
        app: method === "APP_START" ? app : undefined,
      });
      await loadApps();
    } finally {
      setStarting((prev) => prev.filter((id) => id !== app.appId));
    }
  }
  const installCommand = String.raw`powershell -ExecutionPolicy Bypass -File ".\installers\windows\install.ps1" -ExtensionId ${extension ? chrome.runtime.id : "<ExtensionId>"}`;
  const hostRecovery = hostError && (
    <div className="error host-recovery" role="alert">
      <p>{hostError}</p>
      <p className="muted">{t("localHostRequirement")}</p>
      <div className="settings-actions">
        <button type="button" className="primary" onClick={openLocalHostDownload}>
          {t("downloadLocalHost")}
        </button>
        <button type="button" onClick={() => void loadApps()}>{t("reconnect")}</button>
      </div>
      <details>
        <summary>{t("localHostAlreadyInstalled")}</summary>
        <p>{t("localHostTroubleshoot")}</p>
        <p>{t("installFromRepoRoot")}</p>
        <code className="install-command">{installCommand}</code>
        <button type="button" onClick={() => void navigator.clipboard.writeText(installCommand)
          .catch((e: Error) => setError(e.message))}>{t("copyInstallCommand")}</button>
      </details>
    </div>
  );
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
      setCollapsed((items) => expandActiveWorkspace(items, id));
    }
  }, [view?.activeId]);
  const applySmartCollapse = useCallback((currentView?: View) => {
    const v = currentView ?? view;
    if (!v) return;
    const { collapsedWorkspaces, appsCollapsed } = computeSmartCollapse(v);
    setAppsCollapsed(appsCollapsed);
    setCollapsed(collapsedWorkspaces);
  }, [view]);
  useEffect(() => {
    if (view && grouped && !initialCollapseApplied.current) {
      initialCollapseApplied.current = true;
      applySmartCollapse(view);
    }
  }, [view, grouped, applySmartCollapse]);
  if (!view)
    return (
      <div className="boot" role="status">
        {panelError?.message || t("loading")}
        {panelError && <button onClick={() => void refresh()}>{t("retry")}</button>}
      </div>
    );
  const visibleWorkspaces = view.config.workspaces.filter((w) => !w.hidden);
  const hiddenWorkspaces = view.config.workspaces.filter((w) => Boolean(w.hidden));
  const workspace = visibleWorkspaces.find((w) => w.id === view.activeId) ||
    view.config.workspaces.find((w) => w.id === view.activeId) ||
    visibleWorkspaces[0] ||
    view.config.workspaces[0];
  const activeTab = view.tabs.find((t) => t.active);
  const isAppActive = Boolean(activeTab?.appId && !activeTab.workspaceId);
  const currentWorkspaceId = isAppActive ? undefined : (activeTab?.workspaceId ?? workspace?.id);
  const isWorkspaceOpen = (workspaceId: string) => !collapsed.includes(workspaceId);
  const toggleWorkspace = (workspaceId: string) => {
    setCollapsed((items) => toggleWorkspaceCollapse(items, workspaceId));
  };
  const currentWorkspace = view.config.workspaces.find((w) => w.id === currentWorkspaceId) || workspace;
  const workspaceMenuItems = (workspace: Workspace) => (
            <>
              <button
                onClick={() =>
                  setEditor({ kind: "workspace", id: workspace.id })
                }
              >
                {t("editWorkspace")}
              </button>
              <button
                disabled={busy || !view.tabs.some((tab) => tab.workspaceId === workspace.id)}
                onClick={() => void act({ type: "WORKSPACE_CLOSE", id: workspace.id })}
              >
                {t("closeGroup")}
              </button>
              <button
                disabled={busy || visibleWorkspaces.length <= 1}
                title={visibleWorkspaces.length <= 1 ? t("atLeastOneVisibleWorkspace") : view.tabs.some((tab) => tab.workspaceId === workspace.id) ? t("closeAndHideWorkspaceTitle") : t("hideWorkspaceTitle")}
                onClick={() => void act({ type: "WORKSPACE_HIDE", id: workspace.id })}
              >
                {view.tabs.some((tab) => tab.workspaceId === workspace.id) ? t("closeAndHideWorkspace") : t("hideWorkspace")}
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
                {grouped ? t("moveUp") : t("moveForward")}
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
                {grouped ? t("moveDown") : t("moveBackward")}
              </button>
              <button
                className="danger"
                disabled={view.config.workspaces.length === 1}
                onClick={() => setEditor({ kind: "delete", id: workspace.id })}
              >
                {t("deleteWorkspace")}
              </button>
            </>
  );
  const workspaceMenu = (workspace: Workspace) => (
    <button
      type="button"
      className="icon-button"
      aria-label={t("workspaceActions")}
      title={t("workspaceActions")}
      aria-haspopup="menu"
      onClick={(event) => openContextMenu(event, { kind: "workspace", id: workspace.id })}
    >
      <Icon name="more" />
    </button>
  );
  const appTab = (appId: string) => view.tabs.find((item) => item.appId === appId);
  // 应用菜单：应用管理行、Dock 应用图标共用同一套菜单项与工作区标签渲染。
  const appMenuItems = (app: AppInfo, workspaceId?: string, tabId?: number) => {
    const linked = view.config.apps.filter((link) => link.appId === app.appId);
    const running = app.status === "ready" || starting.includes(app.appId);
    return (
      <>
        <button type="button" onClick={() => void appAction(app, running ? "APP_STOP" : "APP_START", workspaceId)}>
          {running ? t("stop") : t("start")}
        </button>
        <button
          type="button"
          disabled={starting.includes(app.appId)}
          onClick={() => void appAction(app, "APP_STOP", workspaceId).then(() => appAction(app, "APP_START", workspaceId))}
        >
          {t("restart")}
        </button>
        <button type="button" onClick={() => void showAppLogs(app)}>
          {t("logs")}
        </button>
        <button
          type="button"
          onClick={() => {
            void send<AppConfig>({ type: "NATIVE", method: "APP_CONFIG", appId: app.appId })
              .then((config) => setEditor({ kind: "app", config, workspaceId }))
              .catch((e: Error) => setError(e.message));
          }}
        >
          {t("edit")}
        </button>
        {tabId !== undefined && (
          <button type="button" onClick={() => void act({ type: "TAB_REMOVE", tabId, close: true })}>
            {t("close")}
          </button>
        )}
        {workspaceId ? (
          <button type="button" onClick={() => void act({ type: "APP_LINK", appId: app.appId, workspaceId, remove: true })}>
            {t("removeFromWorkspace")}
            {(() => {
              const current = view.config.workspaces.find((item) => item.id === workspaceId);
              return current ? <> <WorkspaceChip workspace={current} /></> : null;
            })()}
          </button>
        ) : (
          <>
            {view.config.workspaces
              .filter((w) => !linked.some((link) => link.workspaceId === w.id))
              .map((w) => (
                <button key={`add:${w.id}`} type="button" onClick={() => void act({ type: "APP_LINK", appId: app.appId, workspaceId: w.id })}>
                  {t("addTo")} <WorkspaceChip workspace={w} />
                </button>
              ))}
            {linked.map((link) => {
              const w = view.config.workspaces.find((item) => item.id === link.workspaceId);
              return w ? (
                <button key={`remove:${w.id}`} type="button" onClick={() => void act({ type: "APP_LINK", appId: app.appId, workspaceId: w.id, remove: true })}>
                  {t("removeFromWorkspace")} <WorkspaceChip workspace={w} />
                </button>
              ) : null;
            })}
          </>
        )}
      </>
    );
  };
  const dockMenuItems = (item: Extract<ContextMenuTarget, { kind: "dock" }>["item"]) => (
    item.kind === "shortcut" ? (
      <>
        <button type="button" onClick={() => setEditor({ kind: "shortcut", workspaceId: item.workspaceId, item: item.shortcut })}>
          {t("edit")}
        </button>
        {view.config.workspaces.filter((w) => w.id !== item.workspaceId).map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => void act({
              type: "SHORTCUT_MOVE_WORKSPACE",
              id: item.shortcut.id,
              sourceWorkspaceId: item.workspaceId,
              workspaceId: w.id,
            })}
          >
            {t("moveToWorkspace")} <WorkspaceChip workspace={w} />
          </button>
        ))}
        {item.tabId !== undefined && (
          <button type="button" onClick={() => void act({ type: "TAB_REMOVE", tabId: item.tabId!, close: true })}>
            {t("close")}
          </button>
        )}
        <button
          type="button"
          className="danger"
          onClick={() => removeShortcutWithUndo(item.shortcut, item.tabId)}
        >
          {t("unpinShortcut")}
        </button>
      </>
    ) : appMenuItems(item.app, item.workspaceId, item.tabId)
  );
  // 右键行时打开该行自己的操作菜单，而不是浏览器原生菜单。
  const openRowMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    const details = event.currentTarget.querySelector<HTMLDetailsElement>("details.menu");
    if (!details) return false;
    document.querySelectorAll<HTMLDetailsElement>("details.menu[open]").forEach((open) => {
      if (open !== details) open.open = false;
    });
    details.open = true;
    details.querySelector<HTMLElement>("summary")?.focus();
    return true;
  };
  const renderAppRow = (app: AppInfo) => {
    const tab = appTab(app.appId);
    const openAppMenu = (event: ReactMouseEvent<HTMLElement>) =>
      openContextMenu(event, { kind: "app", app, tabId: tab?.id });
    return <div className={`row app-row${tab?.active ? " active" : ""}`} key={app.appId} onContextMenu={openAppMenu}>
      <button
        className="row-main"
        title={
          app.error || `${t(statusKeyMap[starting.includes(app.appId) ? "starting" : app.status] || "status_stopped")}${app.previewUrl ? ` · ${app.previewUrl}` : ` · ${t("appRecognizeUrlAfterStart")}`}`
        }
        disabled={starting.includes(app.appId)}
        onClick={() => {
          if (tab && app.status === "ready" && sameOrigin(tab.url, app.previewUrl)) void act({ type: "TAB_FOCUS", tabId: tab.id });
          else void appAction(app, "APP_START");
        }}
      >
        <span className={`row-icon${!(app.status === "ready" || starting.includes(app.appId) || Boolean(tab)) ? " is-closed" : ""}`}><TabIcon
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
        {app.status === "ready" && <span className="app-badge">{t("status_ready")}</span>}
      </button>
      <div className="row-tools">
        {tab && (
          <Tool label={t("closeAppTab", { name: app.displayName })} icon="close" onClick={() => void act({ type: "TAB_REMOVE", tabId: tab.id, close: true })} />
        )}
        {app.managedByHost && (
          <Tool
            label={t("stop")}
            icon="stop"
            onClick={() => void appAction(app, "APP_STOP")}
            disabled={starting.includes(app.appId)}
          />
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={t("appSpecificActions", { name: app.displayName })}
          title={t("appActions")}
          aria-haspopup="menu"
          onClick={openAppMenu}
        >
          <Icon name="more" />
        </button>
      </div>
    </div>;
  };
  const renderApps = (heading = true) => (<section className="local-apps">
    {heading && <div className="section-heading">
      <h2>{t("appManagement")}</h2>
      <Tool
        label={t("addLocalApp")}
        icon="plus"
        onClick={() => {
          void loadApps();
          setEditor({ kind: "app" });
        }}
      />
    </div>}
    {apps.length === 0 && !hostError && <p className="muted">{t("noLocalApps")}</p>}
    {hostRecovery}
    {apps.map((app) => renderAppRow(app))}
  </section>);
  const renderWorkspace = (workspace: Workspace, heading = true) => {
    const tabs = view.tabs.filter((t) => t.workspaceId === workspace.id);
    const shortcuts = view.config.shortcuts.filter((s) => s.workspaceId === workspace.id);
    const rows = workspaceRows(view.tabs, view.config.shortcuts, view.savedTabs,
      view.config.apps, workspace.id, workspace.pageOrder);
    const savedTabs = rows.flatMap((row) => row.kind === "page" && row.savedTab ? [row.savedTab] : []);

    return <>
        {heading && <div className="section-heading">
          <h1>{workspace.name}</h1>
          {!tabs.length && <small className="workspace-closed">{t("workspaceNotOpen")}</small>}
          {workspaceMenu(workspace)}
        </div>
        }
        <BookmarkFolderWarning workspaceId={workspace.id} busy={busy} onRestore={() => void act({ type: "BOOKMARK_FOLDER_RESTORE", workspaceId: workspace.id })} />
        <WorkspaceDock
          key={workspace.id}
          workspaceId={workspace.id}
          rows={rows}
          view={view}
          apps={apps}
          starting={starting}
          iconRevisions={iconRevisions}
          onAction={act}
          onStart={(app) => void appAction(app, "APP_START", workspace.id)}
          onAdd={(anchor) => showContextMenu({ kind: "dockAdd", workspaceId: workspace.id }, anchor)}
          onMenu={(item, anchor) => showContextMenu({ kind: "dock", item }, anchor)}
        />
        <section aria-label={t("tabsSection")} className="tabs">
          <ul>
            {/* 1. 当前所有打开的标签页 (无论是通过 Dock 打开还是普通打开) */}
            {tabs.map((tabItem) => {
              const matchedPinned = shortcuts.find((s) => s.id === tabItem.shortcutId || (!tabItem.shortcutId && sameOrigin(s.url, tabItem.url) && s.url === tabItem.url));
              const tabDrag = {
                draggable: true,
                onDragStart: (event: ReactDragEvent<HTMLElement>) => {
                  event.dataTransfer.setData("tab", String(tabItem.id));
                  event.dataTransfer.setData("sourceWorkspace", workspace.id);
                },
                onDragOver: (event: ReactDragEvent<HTMLElement>) => {
                  if (!event.dataTransfer.types.includes("page")) event.preventDefault();
                },
                onDrop: (event: ReactDragEvent<HTMLElement>) => {
                  if (event.dataTransfer.getData("page")) return;
                  const source = Number(event.dataTransfer.getData("tab"));
                  if (source && source !== tabItem.id && event.dataTransfer.getData("sourceWorkspace") === workspace.id) {
                    event.preventDefault();
                    event.stopPropagation();
                    void act({
                      type: "TAB_MOVE",
                      tabId: source,
                      index: view.tabs.findIndex((tab) => tab.id === tabItem.id),
                    });
                  }
                },
              };
              return (
              <li
                className={`row ${tabItem.active ? "active" : ""}`}
                key={`tab:${tabItem.id}`}
                onContextMenu={openRowMenu}
                {...tabDrag}
              >
                <button
                  className="row-main"
                  title={tabItem.url}
                  onClick={() => {
                    if (workspace.id !== view.activeId) {
                      void act({ type: "WORKSPACE_ACTIVATE", id: workspace.id });
                    }
                    void act({ type: "TAB_FOCUS", tabId: tabItem.id });
                  }}
                >
                  <span className="row-icon">
                    <TabIcon
                      key={`${tabItem.id}:${iconRevisions[tabItem.url || ""] || 0}`}
                      src={tabItem.favicon}
                      pageUrl={tabItem.url}
                      revision={iconRevisions[tabItem.url || ""]}
                    />
                  </span>
                  <span>{tabItem.title}</span>
                  {tabItem.appId && apps.some((app) => app.appId === tabItem.appId && app.status === "ready") &&
                    <span className="app-badge">{t("status_ready")}</span>}
                  {tabItem.loading && (
                    <span
                      className="loading-dot"
                      role="img"
                      aria-label={t("loading")}
                    />
                  )}
                </button>
                <div className="row-tools">
                  <details className="menu">
                    <summary title={t("moveTab")} aria-label={t("moveTab")}>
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
                                tabId: tabItem.id,
                              })
                            }
                          >
                            {t("moveToWorkspace")} <span className="workspace-chip" data-color={w.color}>{w.name}</span>
                          </button>
                        ))}
                      <button
                        onClick={() =>
                          void act({
                            type: "TAB_REMOVE",
                            tabId: tabItem.id,
                            close: false,
                          })
                        }
                      >
                        {t("removeFromWorkspace")}
                      </button>
                    </div>
                  </details>
                  <Tool
                    className={`pin-tool ${matchedPinned ? "is-pinned" : ""}`}
                    label={matchedPinned ? t("unpinTab", { title: tabItem.title }) : t("pinTab", { title: tabItem.title })}
                    icon="pin"
                    onClick={() => {
                      if (matchedPinned) removeShortcutWithUndo(matchedPinned, tabItem.id);
                      else void act({ type: "SHORTCUT_SAVE", workspaceId: workspace.id, name: tabItem.title, url: tabItem.url, tabId: tabItem.id });
                    }}
                  />
                  <Tool
                    className="row-close"
                    label={t("closeTab", { title: tabItem.title })}
                    icon="close"
                    onClick={() => void act({ type: "TAB_REMOVE", tabId: tabItem.id, close: true })}
                  />
                </div>
              </li>
              );
            })}
            {/* 2. 待恢复的标签 (关闭标签后的留存) */}
            {savedTabs.map((savedTab) => (
              <li
                className="row"
                key={`saved:${savedTab.id}`}
                onContextMenu={openRowMenu}
              >
                <button
                  className="row-main"
                  title={t("restoreSavedTabsTip", { url: savedTab.url })}
                  onClick={() => void act({ type: "WORKSPACE_RESUME", id: workspace.id, savedTabId: savedTab.id })}
                >
                  <span className="row-icon is-closed">
                    <TabIcon
                      key={`saved:${savedTab.id}`}
                      src={savedTab.favicon}
                      pageUrl={savedTab.url}
                    />
                  </span>
                  <span>{savedTab.title}</span>
                </button>
                <div className="row-tools">
                  <Tool
                    className="pin-tool"
                    label={t("pinTab", { title: savedTab.title })}
                    icon="pin"
                    onClick={() => void act({ type: "SHORTCUT_SAVE", workspaceId: workspace.id, name: savedTab.title, url: savedTab.url })}
                  />
                  <Tool
                    className="row-close"
                    label={t("removeSavedTab", { title: savedTab.title })}
                    icon="close"
                    onClick={() => void act({ type: "SAVED_TAB_REMOVE", workspaceId: workspace.id, id: savedTab.id })}
                  />
                </div>
              </li>
            ))}
          </ul>
          <div className="add-menu">
            <button className="add-row" type="button"
              aria-expanded={addMenuOpen === workspace.id}
              aria-controls={`add-page-menu-${workspace.id}`}
              onClick={() => {
                setAddMenuSelected([]);
                setAddMenuOpen((open) => open === workspace.id ? undefined : workspace.id);
              }}>
              <Icon name="plus" size={14} /><span>{t("addPage")}</span>
            </button>
            {addMenuOpen === workspace.id && (
              <div className="add-menu-content" id={`add-page-menu-${workspace.id}`}>
                <button onClick={() => { setAddMenuOpen(undefined); void act({ type: "TAB_CREATE_BLANK", workspaceId: workspace.id }); }}>{t("addBlankTab")}</button>
                <button onClick={() => { setAddMenuOpen(undefined); void act({ type: "TAB_ADD", workspaceId: workspace.id }); }}>{t("addCurrentTab")}</button>
                <button onClick={() => { setAddMenuOpen(undefined); setEditor({ kind: "shortcut", workspaceId: workspace.id }); }}>{t("addUrl")}</button>
                {(() => {
                  const addable = sortTabsByRecentlyOpened(view.tabs.filter((tab) => tab.groupId === -1 && !tab.pinned && !tab.appId));
                  const selectedTabs = addable.filter((tab) => addMenuSelected.includes(tab.id));
                  return (
                    <>
                      {addable.map((tab) => (
                        <div
                          role="button"
                          tabIndex={0}
                          title={tab.url}
                          key={tab.id}
                          className="add-menu-tab-row"
                          onClick={() => {
                            setAddMenuOpen(undefined);
                            void act({ type: "TAB_ADD", workspaceId: workspace.id, tabId: tab.id });
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setAddMenuOpen(undefined);
                              void act({ type: "TAB_ADD", workspaceId: workspace.id, tabId: tab.id });
                            }
                          }}
                        >
                          <input
                            type="checkbox"
                            aria-label={`${t("bookmarkSelect")} ${tab.title || tab.url}`}
                            checked={addMenuSelected.includes(tab.id)}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) =>
                              setAddMenuSelected((old) =>
                                event.target.checked
                                  ? [...old, tab.id]
                                  : old.filter((id) => id !== tab.id),
                              )
                            }
                          />
                          <TabIcon src={tab.favicon} /><span>{tab.title}</span>
                        </div>
                      ))}
                      {selectedTabs.length > 0 && (
                        <div className="add-menu-footer">
                          <span>{t("bookmarkSelected", { count: selectedTabs.length })}</span>
                          <button
                            type="button"
                            className="primary"
                            disabled={busy}
                            onClick={() => {
                              setAddMenuOpen(undefined);
                              void (async () => {
                                // 串行：每个 TAB_ADD 会移动分组；仅最后一个切激活。
                                for (const [i, tab] of selectedTabs.entries()) {
                                  const ok = await act({
                                    type: "TAB_ADD",
                                    workspaceId: workspace.id,
                                    tabId: tab.id,
                                    activate: i === selectedTabs.length - 1,
                                  });
                                  if (!ok) return;
                                }
                              })();
                            }}
                          >
                            {t("bookmarkAddSelected")}
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </div>
        </section>
    </>;
  };
  const close = () => setEditor(undefined);
  const dropInWorkspace = (event: ReactDragEvent<HTMLElement>, workspaceId: string, after = false) => {
    event.preventDefault();
    const transfer = event.dataTransfer;
    const draggedWorkspace = transfer.getData("workspace");
    if (draggedWorkspace) {
      if (draggedWorkspace === workspaceId) return;
      const ids = view.config.workspaces.map((workspace) => workspace.id).filter((id) => id !== draggedWorkspace);
      ids.splice(ids.indexOf(workspaceId) + Number(after), 0, draggedWorkspace);
      void act({ type: "WORKSPACE_REORDER", ids });
      return;
    }
    const sourceWorkspaceId = transfer.getData("sourceWorkspace");
    if (!sourceWorkspaceId || sourceWorkspaceId === workspaceId) return;
    const page = transfer.getData("page");
    const entry = parsePageKey(page);
    const tab = transfer.getData("tab");
    if (entry?.kind === "shortcut") {
      void act({ type: "SHORTCUT_MOVE_WORKSPACE", id: entry.id, sourceWorkspaceId, workspaceId });
    } else if (!page && tab) {
      void act({ type: "TAB_MOVE_WORKSPACE", tabId: Number(tab), sourceWorkspaceId, workspaceId });
    }
  };
  const appWithError = panelError?.app;
  const editorWorkspace = view.config.workspaces.find((w) =>
    (editor?.kind === "workspace" || editor?.kind === "delete") && w.id === editor.id,
  ) || workspace;
  const newWorkspaceColor = pickRandomColor(view.config.workspaces.map((w) => w.color));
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
    <I18nProvider languageSetting={view.config.settings.language}>
      <div className="panel" data-active-color={(grouped ? currentWorkspace?.color : workspace?.color) || "blue"} data-apps-view={grouped ? isAppActive : showApps}>
      {contextMenu && (() => {
        const target = contextMenu.target;
        const items = target.kind === "workspace"
          ? (() => {
              const workspace = view.config.workspaces.find((item) => item.id === target.id);
              return workspace ? workspaceMenuItems(workspace) : null;
            })()
          : target.kind === "dock"
            ? dockMenuItems(target.item)
            : target.kind === "dockAdd"
              ? <>
                  <button type="button" onClick={() => setEditor({ kind: "openBookmarks", workspaceId: target.workspaceId })}>{t("bookmarkOpenTabs")}</button>
                  <button type="button" onClick={() => setEditor({ kind: "shortcut", workspaceId: target.workspaceId })}>{t("bookmarkInputUrl")}</button>
                  <button type="button" onClick={() => setEditor({ kind: "bookmarkImport", workspaceId: target.workspaceId })}>{t("bookmarkImport")}</button>
                </>
              : appMenuItems(target.app, target.workspaceId, target.tabId);
        return items && (
          <ContextMenu x={contextMenu.x} y={contextMenu.y} onClose={closeContextMenu} keyboardTrigger={contextMenu.keyboardTrigger}>
            {items}
          </ContextMenu>
        );
      })()}
      {!grouped && <nav className="workspace-switcher" aria-label={t("workspaces")} ref={workspaceNavRef}>
        <svg className="workspace-outline" aria-hidden="true"><path d={workspaceOutline} /></svg>
        <div className={`workspace-list-wrap${workspaceOverflow.left ? " overflow-left" : ""}${workspaceOverflow.right ? " overflow-right" : ""}`}>
        <div className="workspace-list" ref={workspaceListRef} onScroll={updateWorkspaceOverflow}>
        {visibleWorkspaces.map((w) => {
          const hasTabs = view.tabs.some((t) => t.workspaceId === w.id);
          return (
            <button
              key={w.id}
              aria-pressed={!showApps && w.id === workspace.id}
              data-color={w.color}
              data-has-tabs={hasTabs}
              title={w.name}
              draggable
              onContextMenu={(event) => openContextMenu(event, { kind: "workspace", id: w.id })}
              onDragStart={(e) => e.dataTransfer.setData("workspace", w.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(event) => dropInWorkspace(event, w.id)}
              onClick={() => { setShowApps(false); void act({ type: "WORKSPACE_ACTIVATE", id: w.id }); }}
            >
              <span className={`dot ${w.color}${hasTabs ? "" : " is-inactive"}`} />
              <span>{w.name}</span>
            </button>
          );
        })}
        </div>
        </div>
        <button
          className="add-ws-btn"
          type="button"
          title={t("newWorkspace")}
          aria-label={t("newWorkspace")}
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
          <span>{t("appManagement")}</span>
        </button>
      </nav>}
      <main>
        {grouped ? <div className="grouped-view">
          {(() => {
            const hasRunningApps = view.tabs.some((t) => Boolean(t.appId));
            return (
              <section className={`workspace-group group-apps${isAppActive ? " is-current" : ""}${!hasRunningApps ? " is-inactive" : ""}`} data-has-tabs={hasRunningApps}>
                <div className="group-heading">
                  <button className="group-toggle" aria-expanded={!appsCollapsed} onClick={() => setAppsCollapsed((value) => !value)}>
                    {!appsCollapsed ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <span className="workspace-tag"><LayoutGrid size={14} /><span>{t("appManagement")}</span></span>
                  </button>
                  <Tool label={t("addLocalApp")} icon="plus" onClick={() => { void loadApps(); setEditor({ kind: "app" }); }} />
                </div>
                {!appsCollapsed && <div className="group-content">{renderApps(false)}</div>}
              </section>
            );
          })()}
          {visibleWorkspaces.map((item) => {
            const hasTabs = view.tabs.some((tab) => tab.workspaceId === item.id);
            const isOpen = isWorkspaceOpen(item.id);
            const isCurrent = item.id === currentWorkspaceId;
            return <section className={`workspace-group ws-${item.color}${isCurrent ? " is-current" : ""}${!hasTabs ? " is-inactive" : ""}${dropPosition?.id === item.id ? (dropPosition.after ? " drop-after" : " drop-before") : ""}`} data-color={item.color} data-has-tabs={hasTabs} key={item.id}
              onDragOver={(event) => {
                event.preventDefault();
                if (draggingWorkspace && draggingWorkspace !== item.id) {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const after = event.clientY > rect.top + rect.height / 2;
                  setDropPosition((old) => old?.id === item.id && old.after === after ? old : { id: item.id, after });
                }
              }}
              onDrop={(event) => {
                setDropPosition(undefined);
                const rect = event.currentTarget.getBoundingClientRect();
                dropInWorkspace(event, item.id, event.clientY > rect.top + rect.height / 2);
              }}>
              <div
                className="group-heading"
                draggable
                onDragStart={(event) => { event.dataTransfer.setData("workspace", item.id); setDraggingWorkspace(item.id); }}
                onDragEnd={() => { setDraggingWorkspace(undefined); setDropPosition(undefined); }}
                onContextMenu={(event) => openContextMenu(event, { kind: "workspace", id: item.id })}
              >
                <button className="group-toggle" aria-expanded={isOpen} onClick={() => toggleWorkspace(item.id)}>
                  {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  <span className="workspace-tag">
                    <span className={`dot ${item.color}${hasTabs ? "" : " is-inactive"}`} />
                    <span>{item.name}</span>
                  </span>
                </button>
                {workspaceMenu(item)}
              </div>
              {isOpen && <div className="group-content">{renderWorkspace(item, false)}</div>}
            </section>;
          })}
          <button className="add-row new-workspace" onClick={() => setEditor({ kind: "workspace" })}><Plus size={14} /><span>{t("newWorkspace")}</span></button>
        </div> : <>
          {!showApps && renderWorkspace(workspace)}
          {showApps && renderApps()}
        </>}



        {panelError && !editor && (
          <div className="error" role="alert">
            <span>{panelError.message}</span>
            {appWithError && (
              <button type="button" onClick={() => void showAppLogs(appWithError)}>
                {t("viewLogs")}
              </button>
            )}
            <Tool label={t("closeError")} icon="close" onClick={() => setError("")} />
          </div>
        )}
      </main>
      <footer className="panel-footer">
        {searchQuery.trim() && <SearchPanel view={view} query={searchQuery} onOpenPage={(workspaceId, tabId, shortcutId, savedTabId) => {
          void (async () => {
            const opened = tabId !== undefined
              ? await act({ type: "WORKSPACE_ACTIVATE", id: workspaceId }) && await act({ type: "TAB_FOCUS", tabId })
              : shortcutId ? await act({ type: "SHORTCUT_OPEN", id: shortcutId })
              : savedTabId ? await act({ type: "WORKSPACE_RESUME", id: workspaceId, savedTabId }) : false;
            if (opened) { setShowApps(false); setSearchQuery(""); }
          })();
        }} onOpenHistory={(url) => {
          if (!extension) return;
          void chrome.tabs.create({ windowId: view.windowId, url }).then(() => setSearchQuery("")).catch((e: Error) => setError(e.message));
        }} />}
        {!extension && <span className="preview-badge">{t("previewBadge")}</span>}
        <button className="view-switch" onClick={() => {
          setGrouped((value) => {
            const next = !value;
            localStorage.setItem("workspace-view", next ? "grouped" : "focus");
            if (next) {
              applySmartCollapse();
            }
            return next;
          });
        }} title={grouped ? t("switchToGrouped") : t("switchToList")}>
          {grouped ? <AppWindow size={15} /> : <List size={15} />}
          <span>{grouped ? t("viewGrouped") : t("viewList")}</span>
        </button>

        <div className="hidden-workspaces-wrapper">
          <button
            ref={hiddenTriggerRef}
            className={`view-switch hidden-workspaces-switch${showHiddenMenu ? " is-active" : ""}`}
            type="button"
            title={t("hiddenWorkspaces")}
            aria-label={t("hiddenWorkspaces")}
            onClick={() => setShowHiddenMenu((prev) => !prev)}
          >
            <Icon name="eyeOff" size={14} />
            <span>{t("hiddenWorkspacesShort")}</span>
          </button>
          {showHiddenMenu && (
            <div
              ref={hiddenMenuRef}
              className="hidden-workspaces-menu"
              role="menu"
              aria-label={t("hiddenWorkspaces")}
            >
              <div className="hidden-menu-header">
                <span>{t("hiddenWorkspaces")}</span>
                <span className="hidden-menu-badge">{hiddenWorkspaces.length}</span>
              </div>
              <div className="hidden-menu-list">
                {hiddenWorkspaces.length === 0 ? (
                  <div className="hidden-menu-empty">
                    <Icon name="eyeOff" size={20} />
                    <span>{t("hiddenWorkspacesEmpty")}</span>
                  </div>
                ) : (
                  hiddenWorkspaces.map((w) => {
                    const savedCount = view.savedTabs.filter((t) => t.workspaceId === w.id).length;
                    const openCount = view.tabs.filter((t) => t.workspaceId === w.id).length;
                    const pageCount = openCount || savedCount;
                    return (
                      <div key={w.id} className="hidden-workspace-item">
                        <button
                          className="hidden-workspace-main"
                          type="button"
                          title={t("restoreAndOpenTitle")}
                          onClick={() => {
                            setShowHiddenMenu(false);
                            void act({ type: "WORKSPACE_UNHIDE", id: w.id, restoreAndActivate: true });
                          }}
                        >
                          <span className={`dot ${w.color}`} />
                          <span className="hidden-workspace-name">{w.name}</span>
                          <span className="hidden-workspace-count">
                            {pageCount ? t("hiddenWorkspacePageCount", { count: pageCount }) : t("workspaceNotOpen")}
                          </span>
                        </button>
                        <button
                          className="icon-button hidden-workspace-unhide-btn"
                          type="button"
                          title={t("unhideOnlyTitle")}
                          onClick={(e) => {
                            e.stopPropagation();
                            void act({ type: "WORKSPACE_UNHIDE", id: w.id, restoreAndActivate: false });
                          }}
                        >
                          <Icon name="eye" size={13} />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <div className="search-input-row" onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); setSearchQuery(""); }
        }}>
          <Search size={15} aria-hidden="true" />
          <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder={t("searchPlaceholder")} aria-label={t("searchPlaceholder")} />
          {searchQuery && <Tool label={t("searchClear")} icon="close" onClick={() => setSearchQuery("")} />}
        </div>
        <Tool
          label={t("settings")}
          icon="settings"
          onClick={() => setEditor({ kind: "settings" })}
        />
      </footer>
      {editor && (
        <Modal
          title={
            editor.kind === "workspace"
              ? editor.id
                ? t("editWorkspace")
                : t("newWorkspace")
              : editor.kind === "shortcut"
                ? editor.item ? t("editPinnedPage") : t("addPinnedPage")
                : editor.kind === "bookmarkWorkspaceRestore" ? t("restoreWorkspacesTitle")
                : editor.kind === "bookmarkImport" ? t("bookmarkImport")
                : editor.kind === "openBookmarks" ? t("bookmarkOpenTabs")
                : editor.kind === "delete"
                    ? t("deleteWorkspace")
                    : editor.kind === "settings"
                      ? t("settings")
                      : editor.kind === "logs"
                          ? editor.name
                          : editor.config
                            ? t("editApp")
                            : t("addLocalApp")
          }
          close={close}
        >
          {editor.kind === "bookmarkWorkspaceRestore" && <BookmarkWorkspaceRestore view={view} busy={busy} submit={bookmarkAction} close={close} />}
          {editor.kind === "bookmarkImport" && <BookmarkDialog
            workspace={view.config.workspaces.find((w) => w.id === editor.workspaceId)!}
            existingUrls={view.config.shortcuts.filter((s) => s.workspaceId === editor.workspaceId).map((s) => s.url)}
            busy={busy} submit={bookmarkAction} close={close} />}
          {editor.kind === "openBookmarks" && (
            <BookmarkOpenList
              workspaceId={editor.workspaceId}
              view={view}
              busy={busy}
              onSelect={(tab) =>
                void act(
                  {
                    type: "SHORTCUT_SAVE",
                    workspaceId: editor.workspaceId,
                    name: tab.title || tab.url,
                    url: tab.url,
                    // 跨工作区或未分组的标签也带上 tabId，后台会把它移入目标工作区。
                    ...(!tab.pinned && !tab.appId ? { tabId: tab.id } : {}),
                  },
                  true,
                )
              }
              onSelectMany={async (tabs) => {
                // 后台每个 SHORTCUT_SAVE 都可能移动标签并写 session，必须串行。
                const done: number[] = [];
                for (const tab of tabs) {
                  const ok = await act({
                    type: "SHORTCUT_SAVE",
                    workspaceId: editor.workspaceId,
                    name: tab.title || tab.url,
                    url: tab.url,
                    ...(!tab.pinned && !tab.appId ? { tabId: tab.id } : {}),
                  });
                  if (!ok) return done;
                  done.push(tab.id);
                }
                setEditor(undefined);
                return done;
              }}
            />
          )}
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
                {t("name")}
                <input
                  name="name"
                  autoFocus
                  required
                  maxLength={60}
                  defaultValue={editor.id ? editorWorkspace.name : ""}
                />
              </label>
              <ColorPicker initialColor={editor.id ? editorWorkspace.color : newWorkspaceColor} />
              <div className="form-actions">
                {!editor.id && (
                  <button
                    type="button"
                    onClick={() => setEditor({ kind: "bookmarkWorkspaceRestore" })}
                  >
                    {t("createFromBookmarks")}
                  </button>
                )}
                <button className="primary" disabled={busy}>
                  {t("save")}
                </button>
              </div>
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
                {t("name")}
                <input
                  name="name"
                  required
                  autoFocus
                  defaultValue={editor.item?.name}
                />
              </label>
              <label>
                {t("url")}
                <input
                  name="url"
                  type="url"
                  required
                  defaultValue={editor.item?.url}
                />
              </label>
              <button className="primary" disabled={busy}>
                {t("save")}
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
                  deleteBookmarks: data.get("deleteBookmarks") === "on",
                }))
              }
            >
              <p>{t("deleteWorkspaceConfirmTitle", { name: editorWorkspace.name })}</p>
              <p>{t("deleteWorkspaceConfirmDesc")}</p>
              <label className="check">
                <input type="checkbox" name="closeTabs" />
                {t("closeAssociatedTabs")}
              </label>
              <label className="check">
                <input type="checkbox" name="deleteBookmarks" />
                {t("deleteWorkspaceBookmarks")}
              </label>
              <button className="danger-button" disabled={busy}>
                {t("delete")}
              </button>
            </form>
          )}
          {editor.kind === "settings" && (
            <div className="settings">
              <div className="settings-section">
                <h3>{t("workspaceSettings")}</h3>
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
                  {t("autoGroup")}
                </label>
              </div>
              <div className="settings-section">
                <h3 id="close-group-default">{t("closeGroupDefault")}</h3>
                <select
                  aria-labelledby="close-group-default"
                  disabled={busy}
                  value={view.config.settings.clearPagesOnGroupClose !== false ? "clear" : "keep"}
                  onChange={(e) =>
                    void act({
                      type: "SETTINGS",
                      settings: {
                        ...view.config.settings,
                        clearPagesOnGroupClose: e.target.value === "clear",
                      },
                    })
                  }
                >
                  <option value="clear">{t("closeGroupClearPages")}</option>
                  <option value="keep">{t("closeGroupKeepPages")}</option>
                </select>
                <p>{t("closeGroupExplanation")}</p>
              </div>
              <div className="settings-section">
                <h3>{t("shortcutsSettings")}</h3>
                <p>{t("shortcutsDesc")}</p>
                <button
                  onClick={() => {
                    if (extension)
                      void chrome.tabs.create({
                        url: "chrome://extensions/shortcuts",
                      });
                  }}
                >
                  {t("configureShortcuts")}
                </button>
              </div>
              <div className="settings-section">
                <h3>{t("language")}</h3>
                <p>{t("languageDesc")}</p>
                <select
                  value={view.config.settings.language ?? "auto"}
                  onChange={(e) =>
                    void act({
                      type: "SETTINGS",
                      settings: {
                        ...view.config.settings,
                        language: e.target.value as Language,
                      },
                    })
                  }
                >
                  <option value="auto">{t("languageAuto")}</option>
                  <option value="zh">{t("languageZh")}</option>
                  <option value="en">{t("languageEn")}</option>
                </select>
              </div>
              <div className="settings-section">
                <h3>{t("backupSettings")}</h3>
                <p>{t("backupDesc")}</p>
                <div className="settings-actions">
                  <button onClick={download}>{t("exportConfig")}</button>
                  <button type="button" onClick={() => setEditor({ kind: "bookmarkWorkspaceRestore" })}>{t("restoreWorkspacesTitle")}</button>
                  <label className="file-button">
                    <span>{t("importConfig")}</span>
                    <input
                      type="file"
                      accept=".json"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          if (file.size > 1024 * 1024)
                            throw new Error(t("fileTooLarge"));
                          const config = JSON.parse(await file.text()) as Config;
                          if (confirm(t("importConfirm")))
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
                <h3>{t("localApps")}</h3>
                <p>{t("localHostSettingsDesc")}</p>
                <div className="settings-actions">
                  <button type="button" className="primary" onClick={openLocalHostDownload}>
                    {t("downloadLocalHost")}
                  </button>
                </div>
                <details>
                  <summary>{t("localHostAlreadyInstalled")}</summary>
                  <p>{t("localHostTroubleshoot")}</p>
                  <p>{t("installFromRepoRoot")}</p>
                  <code className="install-command">{installCommand}</code>
                  <button type="button" onClick={() => void navigator.clipboard.writeText(installCommand)
                    .catch((e: Error) => setError(e.message))}>{t("copyInstallCommand")}</button>
                </details>
              </div>
              <div className="settings-section">
                <h3>{t("privacy")}</h3>
                <p>{t("privacyDesc")}</p>
                <button type="button" onClick={openPrivacyPolicy}>{t("viewPrivacyPolicy")}</button>
              </div>
            </div>
          )}
          {editor.kind === "logs" && (
            <pre className="logs">{editor.text || t("noLogs")}</pre>
          )}
          {editor.kind === "app" && (
            <>
              {hostError ? (
                hostRecovery
              ) : (
                <AppEditor
                  config={editor.config}
                  busy={busy}
                  workspaces={view.config.workspaces.map((w) => ({ id: w.id, name: w.name }))}
                  workspaceId={editor.workspaceId ?? currentWorkspaceId ?? workspace.id}
                  save={async (config, workspaceId) => {
                    setBusy(true);
                    setFormError("");
                    try {
                      await send({
                        type: "NATIVE",
                        method: "APP_REGISTER",
                        appId: config.appId,
                        config,
                      });
                      // 新建应用时加入所选工作区；编辑已有应用不改动关联。
                      if (!editor.config && workspaceId) {
                        setView(await send<View>({
                          type: "APP_LINK",
                          appId: config.appId,
                          workspaceId,
                        }));
                      }
                      close();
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
                          if (!confirm(t("deleteAppConfirm"))) return;
                          try {
                            // 后台会同时清除所有工作区关联并关闭管理页。
                            await send({
                              type: "NATIVE",
                              method: "APP_UNREGISTER",
                              appId: editor.config!.appId,
                            });
                            await loadApps();
                            close();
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
      {extension && !privacyAcked && <PrivacyGate onStart={acknowledgePrivacy} />}
      {toast && <Toast key={toast.id} toast={toast} onClose={closeToast} />}
      </div>
    </I18nProvider>
  );
}
