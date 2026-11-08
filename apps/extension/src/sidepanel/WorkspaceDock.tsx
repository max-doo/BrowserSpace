import { Fragment, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import type { Action, AppInfo, Shortcut, Tab, View } from "../../../../packages/contracts/workspace";
import { pageKey } from "../../../../packages/contracts/page-order";
import { useI18n } from "../i18n/context";
import { Icon, sameOrigin, TabIcon } from "./icons";
import type { WorkspaceRow } from "./page-rows";

type DockItem = (
  | { kind: "shortcut"; shortcut: Shortcut }
  | { kind: "app"; app: AppInfo }
) & { tab?: Tab };

export type DockMenuItem = (
  | { kind: "shortcut"; shortcut: Shortcut }
  | { kind: "app"; app: AppInfo }
) & { workspaceId: string; tabId?: number };

type MenuAnchor = { x: number; y: number; keyboardTrigger?: HTMLButtonElement };

export function WorkspaceDock({ workspaceId, rows, view, apps, starting, iconRevisions, onAction, onStart, onAdd, onMenu }: {
  workspaceId: string;
  rows: WorkspaceRow[];
  view: View;
  apps: AppInfo[];
  starting: string[];
  iconRevisions: Record<string, number>;
  onAction: (action: Action) => void;
  onStart: (app: AppInfo) => void;
  onAdd: (anchor: MenuAnchor) => void;
  onMenu: (item: DockMenuItem, anchor: MenuAnchor) => void;
}) {
  const { t } = useI18n();
  const [pointed, setPointed] = useState<{ label: string; button: HTMLButtonElement }>();
  const [dragging, setDragging] = useState<string>();
  const [drop, setDrop] = useState<{ key: string; after: boolean }>();
  const dockRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const label = labelRef.current;
    if (!pointed || !label) return;
    const positionLabel = () => {
      const item = pointed.button.getBoundingClientRect();
      const gap = 6, edge = 4;
      const left = item.left + item.width / 2 - label.offsetWidth / 2;
      const below = item.bottom + gap;
      label.style.left = `${Math.max(edge, Math.min(left, window.innerWidth - label.offsetWidth - edge))}px`;
      label.style.top = `${below + label.offsetHeight <= window.innerHeight - edge ? below : Math.max(edge, item.top - label.offsetHeight - gap)}px`;
    };
    positionLabel();
    window.addEventListener("scroll", positionLabel, true);
    window.addEventListener("resize", positionLabel);
    return () => {
      window.removeEventListener("scroll", positionLabel, true);
      window.removeEventListener("resize", positionLabel);
    };
  }, [pointed]);

  const items = rows.flatMap<DockItem>((row) => {
    if (row.kind === "page") return row.shortcut ? [{ kind: "shortcut", shortcut: row.shortcut, tab: row.tab }] : [];
    const app = apps.find((item) => item.appId === row.appId);
    return app ? [{ kind: "app", app, tab: view.tabs.find((tab) => tab.appId === app.appId) }] : [];
  });

  const firstApp = items.findIndex((item) => item.kind === "app");
  const separator = firstApp > 0 && items.slice(firstApp).every((item) => item.kind === "app") ? firstApp : -1;
  const afterMidpoint = (event: DragEvent<HTMLButtonElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX > bounds.left + bounds.width / 2;
  };

  return <div className="app-dock-container">
    <div className="app-dock" role="group" aria-label={t("workspaceDock")} ref={dockRef} onMouseLeave={() => setPointed(undefined)}>
      {items.map((item, index) => {
        const { tab } = item;
        const isApp = item.kind === "app";
        const id = isApp ? item.app.appId : item.shortcut.id;
        const key = pageKey(item.kind, id);
        const name = isApp ? item.app.displayName : item.shortcut.name;
        const ready = isApp && item.app.status === "ready";
        const label = ready ? `${name} · ${t("status_ready")}` : name;
        const url = isApp ? item.app.previewUrl : item.shortcut.url;
        const source = view.iconSources[`${isApp ? "app" : "page"}:${id}`];
        const icon = sameOrigin(source?.pageUrl, url) ? source : undefined;
        const running = Boolean(tab) || ready || (isApp && starting.includes(id));
        const active = Boolean(tab?.active && tab.workspaceId === workspaceId);
        const dropClass = drop?.key === key ? (drop.after ? " page-drop-after" : " page-drop-before") : "";
        const menuItem: DockMenuItem = { ...item, workspaceId, tabId: tab?.id };
        return <Fragment key={key}>
          {index === separator && <div className="dock-separator" aria-hidden="true" />}
          <button
            type="button"
            className={`dock-item${running ? " is-running" : ""}${active ? " is-active" : ""}${dropClass}`}
            aria-label={label}
            aria-keyshortcuts="Shift+F10"
            draggable
            onMouseEnter={(event) => setPointed({ label, button: event.currentTarget })}
            onFocus={(event) => setPointed({ label, button: event.currentTarget })}
            onBlur={() => setPointed(undefined)}
            onClick={() => {
              if (tab && (!isApp || (tab.workspaceId === workspaceId && ready && sameOrigin(tab.url, url)))) {
                if (workspaceId !== view.activeId) onAction({ type: "WORKSPACE_ACTIVATE", id: workspaceId });
                onAction({ type: "TAB_FOCUS", tabId: tab.id });
              } else if (isApp) {
                onStart(item.app);
              } else {
                onAction({ type: "SHORTCUT_OPEN", id });
              }
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              onMenu(menuItem, { x: event.clientX, y: event.clientY });
            }}
            onKeyDown={(event) => {
              if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
              event.preventDefault();
              const trigger = event.currentTarget;
              const { left, bottom } = trigger.getBoundingClientRect();
              onMenu(menuItem, { x: left, y: bottom, keyboardTrigger: trigger });
            }}
            onDragStart={(event) => {
              event.dataTransfer.setData("page", key);
              event.dataTransfer.setData("sourceWorkspace", workspaceId);
              event.dataTransfer.effectAllowed = "move";
              setDragging(key);
            }}
            onDragEnd={() => { setDragging(undefined); setDrop(undefined); }}
            onDragOver={(event) => {
              if (!dragging || dragging === key) return;
              event.preventDefault();
              event.stopPropagation();
              const after = afterMidpoint(event);
              setDrop((old) => old?.key === key && old.after === after ? old : { key, after });
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setDrop((old) => old?.key === key ? undefined : old);
              }
            }}
            onDrop={(event) => {
              if (event.dataTransfer.getData("sourceWorkspace") !== workspaceId) return;
              const source = event.dataTransfer.getData("page");
              if (!source) return;
              event.preventDefault();
              event.stopPropagation();
              setDrop(undefined);
              if (source !== key) onAction({ type: "PAGE_MOVE", workspaceId, source, target: key, after: afterMidpoint(event) });
            }}
          >
            <TabIcon dock src={tab?.favicon} pageUrl={url || tab?.url} storedImage={icon?.image}
              fallbackSrc={icon?.iconUrl} revision={iconRevisions[url]} />
            {isApp && <span className="local-badge" aria-hidden="true">&gt;_</span>}
          </button>
        </Fragment>;
      })}
      <button className="dock-add-btn" type="button" title={t("addPinnedPage")} aria-label={t("addPinnedPage")} onClick={(event) => { const { left, bottom } = event.currentTarget.getBoundingClientRect(); onAdd({ x: left, y: bottom, keyboardTrigger: event.currentTarget }); }}>
        <Icon name="plus" size={13} />
      </button>
    </div>
    {pointed && createPortal(<span className="dock-item-name" ref={labelRef} aria-hidden="true">{pointed.label}</span>, document.body)}
  </div>;
}
