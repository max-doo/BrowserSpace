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
  const candidateTabs = sortTabsByRecentlyOpened(
    view.tabs.filter((tab) => /^https?:/i.test(tab.url)),
  );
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
            const alreadyBookmarked = view.config.shortcuts.some(
              (s) => s.workspaceId === workspaceId && s.url === tab.url,
            );
            const selectable = !alreadyBookmarked && !tab.pinned && !tab.appId;
            const checked = selected.includes(tab.id);
            return (
              <div
                key={tab.id}
                className={`bookmark-open-item${alreadyBookmarked ? " is-disabled" : ""}`}
                role="button"
                tabIndex={alreadyBookmarked ? -1 : 0}
                aria-disabled={busy || alreadyBookmarked}
                title={
                  alreadyBookmarked
                    ? `${tab.title || tab.url} (${t("bookmarkAlreadyAdded")})`
                    : `${tab.title || tab.url}\n${tab.url}`
                }
                onClick={() => {
                  if (busy || alreadyBookmarked) return;
                  onSelect(tab);
                }}
                onKeyDown={(event) => {
                  if (busy || alreadyBookmarked) return;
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
                {alreadyBookmarked && (
                  <span className="bookmark-open-badge">
                    {t("bookmarkAlreadyAdded")}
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
