import { useState } from "react";
import { sortTabsByRecentlyOpened, type Tab, type View } from "../../../../packages/contracts/workspace";
import { useI18n } from "../i18n/context";
import { TabIcon } from "./icons";

export function BookmarkOpenList({
  workspaceId,
  view,
  busy,
  onSelect,
  onSelectMany,
}: {
  workspaceId: string;
  view: View;
  busy: boolean;
  onSelect: (tab: Tab) => void;
  onSelectMany: (tabs: Tab[]) => Promise<number[] | undefined>;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  // 已加入当前工作区的标签不再出现在列表里：URL 已在收藏中，或已绑定收藏（页面跳转过）。
  const bookmarkedUrls = new Set(
    view.config.shortcuts
      .filter((s) => s.workspaceId === workspaceId)
      .map((s) => s.url),
  );
  const candidateTabs = sortTabsByRecentlyOpened(
    view.tabs.filter(
      (tab) =>
        /^https?:/i.test(tab.url) && !bookmarkedUrls.has(tab.url) && !tab.shortcutId,
    ),
  );
  const workspaceName = (id?: string) =>
    id && id !== workspaceId
      ? view.config.workspaces.find((w) => w.id === id)
      : undefined;
  const q = query.trim().toLocaleLowerCase();
  const filteredTabs = q
    ? candidateTabs.filter(
        (tab) =>
          (tab.title || "").toLocaleLowerCase().includes(q) ||
          (tab.url || "").toLocaleLowerCase().includes(q),
      )
    : candidateTabs;

  if (candidateTabs.length === 0) {
    return <p className="muted">{t("bookmarkNoOpenTabs")}</p>;
  }

  return (
    <div className="bookmark-open-container">
      {candidateTabs.length > 5 && (
        <input
          type="search"
          className="bookmark-open-search"
          placeholder={t("bookmarkSearchTabs")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t("bookmarkSearchTabs")}
          autoFocus
        />
      )}
      <div className="bookmark-open-list" role="list">
        {filteredTabs.length === 0 ? (
          <p className="muted">{t("searchNoMatchingPages")}</p>
        ) : (
          filteredTabs.map((tab) => {
            const other = workspaceName(tab.workspaceId);
            const selectable = !tab.pinned && !tab.appId;
            const checked = selected.includes(tab.id);
            return (
              <div
                key={tab.id}
                className="bookmark-open-item"
                role="button"
                tabIndex={0}
                aria-disabled={busy}
                title={`${tab.title || tab.url}\n${tab.url}`}
                onClick={() => {
                  if (busy) return;
                  onSelect(tab);
                }}
                onKeyDown={(event) => {
                  if (busy) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(tab);
                  }
                }}
              >
                <input
                  type="checkbox"
                  aria-label={`${t("bookmarkSelect")} ${tab.title || tab.url}`}
                  disabled={!selectable || busy}
                  checked={checked}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) =>
                    setSelected((old) =>
                      event.target.checked
                        ? [...old, tab.id]
                        : old.filter((id) => id !== tab.id),
                    )
                  }
                />
                <TabIcon src={tab.favicon} pageUrl={tab.url} />
                <span className="bookmark-open-title">
                  {tab.title || tab.url}
                </span>
                {other && (
                  <span
                    className="bookmark-open-badge"
                    title={t("bookmarkInOtherWorkspace", { name: other.name })}
                  >
                    <span className={`dot ${other.color}`} aria-hidden="true" />
                    {other.name}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
      <div className="bookmark-actions">
        <span>{t("bookmarkSelected", { count: selected.length })}</span>
        <button
          type="button"
          className="primary"
          disabled={!selected.length || busy}
          onClick={() => {
            const tabs = candidateTabs.filter((tab) => selected.includes(tab.id));
            if (!tabs.length) return;
            void onSelectMany(tabs).then((doneIds) => {
              if (doneIds?.length)
                setSelected((old) => old.filter((id) => !doneIds.includes(id)));
            });
          }}
        >
          {t("bookmarkAddSelected")}
        </button>
      </div>
    </div>
  );
}
