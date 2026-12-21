"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Account } from "@/lib/directory";
import AccountCard from "./AccountCard";
import Pager from "./Pager";
import SearchBox from "./SearchBox";
import { FilterIcon, UserIcon } from "./icons";

/** Presentational list. DirectoryClient owns query, tag filter, page and selection. */
export default function AccountList({
  filtered,
  pageItems,
  page,
  totalPages,
  pageSize,
  onPage,
  selectedUid,
  onSelect,
  onAdd,
  query,
  onQueryChange,
  tags,
  tagFilter,
  onTagFilter,
  scrollRef,
}: {
  filtered: Account[];
  pageItems: Account[];
  page: number;
  totalPages: number;
  pageSize: number;
  onPage: (page: number) => void;
  selectedUid: number | undefined;
  onSelect: (uid: number) => void;
  onAdd: () => void;
  query: string;
  onQueryChange: (q: string) => void;
  tags: [string, number][];
  tagFilter: string | null;
  onTagFilter: (tag: string | null) => void;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef(new Map<number, HTMLLIElement>());
  const pendingFocus = useRef<number | null>(null);
  const rovingUid = pageItems.some((a) => a.uid === selectedUid) ? selectedUid : pageItems[0]?.uid;

  // After arrow-key navigation (which may change page), move focus to the chosen card.
  useEffect(() => {
    if (pendingFocus.current == null) return;
    itemRefs.current.get(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  });

  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!filterRef.current?.contains(e.target as Node)) setFilterOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [filterOpen]);

  const onListKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (!filtered.length) return;
    const idx = Math.max(0, filtered.findIndex((a) => a.uid === rovingUid));
    let next = idx;
    if (e.key === "ArrowDown") next = Math.min(filtered.length - 1, idx + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, idx - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = filtered.length - 1;
    else return;
    e.preventDefault();
    const target = filtered[next];
    onPage(Math.floor(next / pageSize) + 1);
    onSelect(target.uid);
    pendingFocus.current = target.uid;
  };

  const pickTag = (t: string | null) => {
    onTagFilter(t);
    setFilterOpen(false);
  };

  return (
    <section className="af-list" aria-label="Accounts">
      <div className="af-list-head">
        <h2>Case Console</h2>
        <button type="button" className="af-btn-dark" onClick={onAdd}>
          <UserIcon size={14} />
          Add customer
        </button>
      </div>

      <div className="af-list-tools">
        <SearchBox value={query} onChange={onQueryChange} />
        <div className="af-filter" ref={filterRef}>
          <button
            type="button"
            className={`af-square-btn${tagFilter ? " is-on" : ""}`}
            aria-label="Filter accounts by tag"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((o) => !o)}
          >
            <FilterIcon size={15} />
          </button>
          {filterOpen && (
            <div className="af-popover" role="menu">
              <p className="af-popover-title">Filter by tag</p>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={tagFilter === null}
                className={`af-popover-item${tagFilter === null ? " is-on" : ""}`}
                onClick={() => pickTag(null)}
              >
                <span>Any tag</span>
              </button>
              {tags.map(([t, n]) => (
                <button
                  key={t}
                  type="button"
                  role="menuitemradio"
                  aria-checked={tagFilter === t}
                  className={`af-popover-item${tagFilter === t ? " is-on" : ""}`}
                  onClick={() => pickTag(t)}
                >
                  <span>{t}</span>
                  <span className="af-popover-count">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="af-list-scroll" ref={scrollRef}>
        <p className="af-list-caption">
          All accounts ({filtered.length}){tagFilter && <span className="af-caption-filter"> · {tagFilter}</span>}
        </p>
        {pageItems.length === 0 ? (
          <p className="af-list-empty">No matching accounts.</p>
        ) : (
          <ul className="af-cards" role="listbox" aria-label="Accounts" onKeyDown={onListKeyDown}>
            {pageItems.map((a) => (
              <AccountCard
                key={a.uid}
                ref={(el) => {
                  if (el) itemRefs.current.set(a.uid, el);
                  else itemRefs.current.delete(a.uid);
                }}
                account={a}
                active={a.uid === selectedUid}
                focusable={a.uid === rovingUid}
                onSelect={onSelect}
              />
            ))}
          </ul>
        )}
      </div>

      <Pager page={page} totalPages={totalPages} total={filtered.length} pageSize={pageSize} onPage={onPage} />
    </section>
  );
}
