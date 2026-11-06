import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Folder, Link } from "lucide-react";
import type { Action, View, Workspace } from "../../../../packages/contracts/workspace";
import { useI18n } from "../i18n/context";
import { extension } from "../infra/client";

type Node = chrome.bookmarks.BookmarkTreeNode;
type Links = { folders?: Record<string, string>; bookmarks?: Record<string, string> };
const leaves = (node: Node): Node[] => node.url ? [node] : (node.children ?? []).flatMap(leaves);
const allowed = (node: Node) => {
  try { const url = new URL(node.url || ""); return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !node.unmodifiable; }
  catch { return false; }
};

export function BookmarkFolderWarning({ workspaceId, onRestore, busy }: { workspaceId: string; onRestore: () => void; busy: boolean }) {
  const { t } = useI18n();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!extension) return;
    let alive = true;
    const check = async () => {
      const stored = await chrome.storage.local.get("bookmarkLinks");
      const id = (stored.bookmarkLinks as Links | undefined)?.folders?.[workspaceId];
      if (!id) { if (alive) setMissing(false); return; }
      try { const [node] = await chrome.bookmarks.get(id); if (alive) setMissing(!node || !!node.url || !!node.unmodifiable); }
      catch { if (alive) setMissing(true); }
    };
    const changed = (message: { type?: string }) => { if (message.type === "CHANGED") void check(); };
    void check();
    chrome.runtime.onMessage.addListener(changed);
    return () => { alive = false; chrome.runtime.onMessage.removeListener(changed); };
  }, [workspaceId]);
  return missing ? <div className="bookmark-folder-alert" role="status"><span>{t("bookmarkFolderMissing")}</span><button type="button" disabled={busy} onClick={onRestore}>{t("bookmarkRestoreFolder")}</button></div> : null;
}

export function BookmarkDialog({ workspace, existingUrls, busy, submit, close }: {
  workspace: Workspace; existingUrls: string[]; busy: boolean;
  submit: (action: Action) => Promise<View | undefined>; close: () => void;
}) {
  const { t } = useI18n();
  const [tree, setTree] = useState<Node[]>([]);
  const [links, setLinks] = useState<Links>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string[]>([]);
  const [result, setResult] = useState<string>();
  useEffect(() => {
    let alive = true;
    if (!extension) return;
    void Promise.all([chrome.bookmarks.getTree(), chrome.storage.local.get("bookmarkLinks")]).then(([nodes, stored]) => {
      if (!alive) return;
      const next = (stored.bookmarkLinks ?? {}) as Links;
      setExpanded(nodes.flatMap((root) => root.children?.map((node) => node.id) ?? []));
      setTree(nodes); setLinks(next); setLoaded(true);
    }).catch((e: Error) => { if (alive) { setError(e.message); setLoaded(true); } });
    return () => { alive = false; };
  }, [workspace.id]);
  const linked = new Set(Object.values(links.bookmarks ?? {}));
  const eligible = (node: Node) => allowed(node) && !linked.has(node.id) && !existingUrls.includes(node.url!);
  const toggle = (items: Node[], checked: boolean) => setSelected((old) => checked
    ? [...new Set([...old, ...items.map((n) => n.id)])]
    : old.filter((id) => !items.some((n) => n.id === id)));
  const draw = (node: Node, depth: number, showChildren = false): React.ReactNode => {
    const items = leaves(node).filter(eligible);
    const matches = (item: Node): boolean => !query || item.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()) || Boolean(item.url?.toLocaleLowerCase().includes(query.toLocaleLowerCase())) || Boolean(item.children?.some(matches));
    if (!showChildren && !matches(node)) return null;
    const expandMatches = showChildren || (!!query && node.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
    const count = items.filter((n) => selected.includes(n.id)).length;
    const folder = !node.url;
    const open = Boolean(query) || expanded.includes(node.id) || node.id === "0";
    return <div key={node.id}>
      {node.id !== "0" && <div className="bookmark-tree-row" style={{ paddingInlineStart: `${Math.min(depth, 8) * 14}px` }}>
        {folder ? <button type="button" className="bookmark-expand" aria-expanded={open} aria-label={`${open ? t("collapse") : t("expand")} ${node.title}`}
          onClick={() => setExpanded((old) => old.includes(node.id) ? old.filter((id) => id !== node.id) : [...old, node.id])}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button> : <span className="bookmark-expand-spacer" />}
        <input type="checkbox" aria-label={`${t("bookmarkSelect")} ${node.title}`} disabled={!items.length} checked={items.length > 0 && count === items.length}
          ref={(el) => { if (el) el.indeterminate = count > 0 && count < items.length; }}
          onChange={(event) => toggle(items, event.target.checked)} />
        {folder ? <Folder size={15} aria-hidden="true" /> : <Link size={15} aria-hidden="true" />}
        <span title={node.url || node.title}>{node.title || t("bookmarks")}</span>
        {node.url && !items.length && <small>{allowed(node) ? t("bookmarkAlreadyAdded") : t("bookmarkUnsupported")}</small>}
      </div>}
      {open && (node.children ?? []).map((child) => draw(child, node.id === "0" ? 0 : depth + 1, expandMatches))}
    </div>;
  };
  if (result) return <><p>{result}</p><div className="bookmark-actions"><button type="button" className="primary" onClick={close}>{t("done")}</button></div></>;
  if (!extension) return <p>{t("bookmarkUnavailable")}</p>;
  if (!loaded) return <p>{t("loading")}</p>;
  return <div>
    <p>{t("bookmarkImportDescription")}</p>
    <input type="search" placeholder={t("bookmarkSearch")} aria-label={t("bookmarkSearch")} value={query} onChange={(e) => setQuery(e.target.value)} />
    <div className="bookmark-tree">{tree.map((node) => draw(node, 0))}</div>
    {error && <p role="alert">{error}</p>}
    <div className="bookmark-actions"><span>{t("bookmarkSelected", { count: selected.length })}</span><button type="button" onClick={close}>{t("cancel")}</button>
      <button type="button" className="primary" disabled={!selected.length || busy} onClick={() => {
        void submit({ type: "BOOKMARK_IMPORT", workspaceId: workspace.id, ids: selected }).then((next) => {
          if (!next) return;
          const added = next.config.shortcuts.filter((s) => s.workspaceId === workspace.id).length - existingUrls.length;
          setResult(t("bookmarkImportResult", { count: Math.max(0, added), skipped: Math.max(0, selected.length - added) }));
        });
      }}>{t("bookmarkImport")}</button></div>
  </div>;
}
