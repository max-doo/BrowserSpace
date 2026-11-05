import { useEffect, useState } from "react";
import { File, History } from "lucide-react";
import type { View } from "../../../../packages/contracts/workspace";
import { useI18n } from "../i18n/context";
import { extension } from "../infra/client";
import { sameOrigin, TabIcon } from "./icons";
import { pageRows } from "./page-rows";

function searchSite(url?: string) {
  if (!url) return "";
  try { return new URL(url).hostname || url; } catch { return url; }
}
export function SearchPanel({ view, query, onOpenPage, onOpenHistory }: {
  view: View;
  query: string;
  onOpenPage: (workspaceId: string, tabId?: number, shortcutId?: string, savedTabId?: string) => void;
  onOpenHistory: (url: string) => void;
}) {
  const { t } = useI18n();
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
      }).catch(() => { if (!cancelled) { setHistory([]); setHistoryError(t("searchHistoryError")); setSearchedHistory(query); } });
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, term, t]);
  const pages = term ? view.config.workspaces.flatMap((workspace) =>
    pageRows(view.tabs.filter((tab) => tab.workspaceId === workspace.id), view.config.shortcuts.filter((item) => item.workspaceId === workspace.id), view.savedTabs.filter((item) => item.workspaceId === workspace.id))
      .filter(({ tab, shortcut, savedTab }) => [shortcut?.name, shortcut?.url, tab?.title, tab?.url, savedTab?.title, savedTab?.url].some((value) => value?.toLocaleLowerCase().includes(term)))
      .map((row) => ({ ...row, workspace })),
  ) : [];
  return <section className="search-menu" aria-label={t("searchResults")}>
    {term ? <div className="search-results">
      <div className="search-group">
      <h2><File size={14} aria-hidden="true" />{t("searchWorkspacePages")}</h2>
      {pages.length ? pages.map(({ tab, shortcut, savedTab, workspace }) => <button className="search-result" key={`${workspace.id}:${shortcut?.id ?? savedTab?.id ?? tab?.id}`} onClick={() => onOpenPage(workspace.id, tab?.id, shortcut?.id, savedTab?.id)}>
        <TabIcon src={tab?.favicon || savedTab?.favicon} pageUrl={shortcut?.url || tab?.url || savedTab?.url}
          fallbackSrc={shortcut && sameOrigin(view.iconSources[`page:${shortcut.id}`]?.pageUrl, shortcut.url)
            ? view.iconSources[`page:${shortcut.id}`].iconUrl : undefined} />
        <span className="search-result-text"><span>{tab?.title || savedTab?.title || shortcut?.name || tab?.url || savedTab?.url}</span><small>{workspace.name} · {searchSite(shortcut?.url || tab?.url || savedTab?.url)}</small></span>
      </button>) : <p className="search-empty">{t("searchNoMatchingPages")}</p>}
      </div>
      <div className="search-group">
      <h2><History size={14} aria-hidden="true" />{t("searchHistory")}</h2>
      {!extension ? <p className="search-empty">{t("searchHistoryUnavailable")}</p> : searchedHistory !== query ? <p className="search-empty" role="status">{t("searchSearching")}</p> : historyError ? <p className="search-empty">{historyError}</p> : history.length ? history.map((item) => <button className="search-result" key={item.id} onClick={() => onOpenHistory(item.url!)}>
        <span className="search-result-text"><span>{item.title || item.url}</span><small>{searchSite(item.url)}</small></span>
      </button>) : <p className="search-empty">{t("searchNoMatchingHistory")}</p>}
      </div>
    </div> : <p className="search-empty search-hint">{t("searchHint")}</p>}
  </section>;
}
