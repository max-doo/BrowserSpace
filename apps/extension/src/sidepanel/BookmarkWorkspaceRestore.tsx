import { useEffect, useState } from "react";
import type { Action, View } from "../../../../packages/contracts/workspace";
import { useI18n } from "../i18n/context";
import { extension } from "../infra/client";

type Folder = { id: string; path: string; count: number; linked: boolean };
export function BookmarkWorkspaceRestore({ view, busy, submit, close }: {
  view: View; busy: boolean; submit: (action: Action) => Promise<View | undefined>; close: () => void;
}) {
  const { t } = useI18n();
  const [folders, setFolders] = useState<Folder[]>();
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [result, setResult] = useState<number>();
  useEffect(() => {
    if (!extension) return;
    let alive = true;
    void Promise.all([chrome.bookmarks.getTree(), chrome.storage.local.get("bookmarkLinks")]).then(([tree, storage]) => {
      if (!alive) return;
      const mapping = (storage.bookmarkLinks as { folders?: Record<string, string> } | undefined)?.folders ?? {};
      const linked = new Set(view.config.workspaces.map((workspace) => mapping[workspace.id]).filter(Boolean));
      const result: Folder[] = [];
      const walk = (node: chrome.bookmarks.BookmarkTreeNode, path: string[], depth: number) => {
        if (node.url || node.unmodifiable) return;
        const parts = node.title ? [...path, node.title] : path;
        if (depth >= 2) result.push({ id: node.id, path: parts.join(" / "), count: (node.children ?? []).filter((child) => Boolean(child.url)).length, linked: linked.has(node.id) });
        (node.children ?? []).forEach((child) => walk(child, parts, depth + 1));
      };
      tree.forEach((node) => walk(node, [], 0));
      setFolders(result);
    }).catch((e: Error) => { if (alive) { setError(e.message); setFolders([]); } });
    return () => { alive = false; };
  }, [view.config.workspaces]);
  if (!extension) return <p>{t("bookmarkUnavailable")}</p>;
  if (result !== undefined) return <><p>{t("restoreWorkspacesResult", { count: result })}</p><div className="bookmark-actions"><button type="button" className="primary" onClick={close}>{t("done")}</button></div></>;
  if (!folders) return <p>{t("loading")}</p>;
  return <div>
    <p>{t("restoreWorkspacesDescription")}</p>
    {error && <p className="error" role="alert">{error}</p>}
    {folders.length === 0 ? <p className="muted">{t("restoreWorkspacesEmpty")}</p> : <div className="bookmark-tree">
      {folders.map((folder) => <label className="bookmark-tree-row" key={folder.id}>
        <input type="checkbox" checked={selected.includes(folder.id)} disabled={folder.linked}
          onChange={(e) => setSelected((old) => e.target.checked ? [...old, folder.id] : old.filter((id) => id !== folder.id))} />
        <span title={folder.path}>{folder.path}</span>
        <small>{folder.linked ? t("restoreWorkspacesLinked") : t("restoreWorkspacesCount", { count: folder.count })}</small>
      </label>)}
    </div>}
    <div className="bookmark-actions"><span>{t("bookmarkSelected", { count: selected.length })}</span><button type="button" onClick={close}>{t("cancel")}</button>
      <button type="button" className="primary" disabled={!selected.length || busy} onClick={() => {
        const before = view.config.workspaces.length;
        void submit({ type: "BOOKMARK_WORKSPACES_RESTORE", ids: selected }).then((next) => { if (next) setResult(next.config.workspaces.length - before); });
      }}>{t("restoreWorkspacesAction")}</button>
    </div>
  </div>;
}
