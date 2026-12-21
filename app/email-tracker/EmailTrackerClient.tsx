"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TrackerRow } from "@/lib/email-tracker";
import type { PaneKey } from "@/lib/panes";
import AppShell, { type ShellUser } from "@/components/AppShell";
import SearchBox from "@/components/SearchBox";
import TrackerDetail from "@/components/TrackerDetail";
import TrackerTable from "@/components/TrackerTable";
import { mailState } from "@/components/tracker-utils";
import { useDismiss } from "@/components/use-dismiss";
import "@/components/email-tracker.css";

type Tab = "pending" | "actioned";
type Open = { id: number; activity: boolean; from: Tab };

const FILTERS = [
  ["invoiceStatus", "Invoice status"],
  ["customerClassification", "Customer classification"],
] as const;
type FilterKey = (typeof FILTERS)[number][0];
const NO_FILTERS: Record<FilterKey, string> = {
  invoiceStatus: "",
  customerClassification: "",
};

/** Owns the rows, so a saved change patches one row and every tab, count and filter follows from it. */
export default function EmailTrackerClient({
  rows: loadedRows,
  readAt,
  counts,
  user,
}: {
  rows: TrackerRow[];
  readAt: number;
  counts: Partial<Record<PaneKey, number>>;
  user: ShellUser;
}) {
  const [rows, setRows] = useState(loadedRows);
  const [lastLoaded, setLastLoaded] = useState(loadedRows);
  const [now, setNow] = useState(readAt);
  const [tab, setTab] = useState<Tab>("pending");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [open, setOpen] = useState<Open | null>(null);
  const dirtyRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const listTop = useRef(0);

  // Next keeps this page's state when you leave and come back: take the newly fetched rows then.
  if (loadedRows !== lastLoaded) {
    setLastLoaded(loadedRows);
    setRows(loadedRows);
    setNow(readAt);
  }

  // Keeps "today" right while the page stays open.
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const inTab = useMemo(() => rows.filter((r) => r.isActioned === (tab === "actioned")), [rows, tab]);
  const pendingCount = tab === "pending" ? inTab.length : rows.length - inTab.length;
  const q = query.trim().toLowerCase();
  const { notStarted, inProgress, all } = useMemo(() => {
    const all = inTab
      .filter(
        (r) =>
          FILTERS.every(([key]) => !filters[key] || r[key] === filters[key]) &&
          (!q ||
            r.invoiceNumber.toLowerCase().includes(q) ||
            r.accountName.toLowerCase().includes(q) ||
            String(r.uid ?? "").includes(q)),
      )
      .sort((a, b) => (b.overdueDays ?? -Infinity) - (a.overdueDays ?? -Infinity) || a.id - b.id);
    const due = (r: TrackerRow) => r.nextAction?.dueOn ?? "9999";
    return {
      all,
      notStarted: all.filter((r) => mailState(r) === "unsent"),
      // Earliest next action first; the sort is stable, so ties stay most overdue first.
      inProgress: all.filter((r) => mailState(r) !== "unsent").sort((a, b) => (due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : 0)),
    };
  }, [inTab, filters, q]);

  // Looked up in all rows, so the invoice stays open when a saved status moves it to the other tab.
  const selected = open && rows.find((r) => r.id === open.id);

  const showInvoice = (id: number, activity: boolean) => {
    listTop.current = listRef.current?.scrollTop ?? 0;
    setOpen({ id, activity, from: tab });
  };
  const showList = () => {
    if (dirtyRef.current && !window.confirm("Discard unsaved changes on this invoice?")) return;
    dirtyRef.current = false;
    setOpen(null);
  };
  // Going back returns to the same place in the list.
  useLayoutEffect(() => {
    if (!selected) listRef.current?.scrollTo({ top: listTop.current });
  }, [selected]);

  const onDirtyChange = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
  }, []);
  const patchRow = useCallback((row: TrackerRow) => setRows((list) => list.map((r) => (r.id === row.id ? row : r))), []);
  const switchTab = (t: Tab) => {
    setTab(t);
    // Filter choices are the values present in a tab, so they don't carry over.
    if (t !== tab) setFilters(NO_FILTERS);
  };

  // A new search, filter or tab starts every table from page 1.
  const listKey = JSON.stringify([tab, q, filters]);

  return (
    <AppShell title="Email Tracker" user={user} counts={{ ...counts, "email-tracker": pendingCount }}>
      <div className="et-page">
        {selected ? (
          <TrackerDetail
            key={selected.id}
            row={selected}
            now={now}
            userEmail={user.email}
            activityOpen={open.activity}
            backLabel={open.from === "pending" ? "Pending invoices" : "Actioned invoices"}
            onRow={patchRow}
            onBack={showList}
            onDirtyChange={onDirtyChange}
          />
        ) : (
          <div className="et-list" ref={listRef}>
            <div className="et-list-head">
              <div className="et-tabs" role="tablist">
                {(["pending", "actioned"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    className={`et-tab${tab === t ? " is-on" : ""}`}
                    onClick={() => switchTab(t)}
                  >
                    {t === "pending" ? "Pending" : "Actioned"}
                    <span className="et-pill">{t === "pending" ? pendingCount : rows.length - pendingCount}</span>
                  </button>
                ))}
              </div>
              <div className="et-tools">
                <SearchBox value={query} label="Search customer, UID, proforma #" placeholder="Search customer, UID, proforma #" onChange={setQuery} />
                <Filters rows={inTab} value={filters} onChange={setFilters} />
              </div>
            </div>

            {tab === "pending" ? (
              <>
                <TrackerTable
                  key={`new${listKey}`}
                  title="Not yet started"
                  variant="new"
                  rows={notStarted}
                  now={now}
                  onOpen={showInvoice}
                />
                <TrackerTable
                  key={`progress${listKey}`}
                  title="Follow-up in progress"
                  variant="progress"
                  rows={inProgress}
                  now={now}
                  onOpen={showInvoice}
                />
              </>
            ) : (
              <TrackerTable
                key={listKey}
                title="Paid and cancelled invoices"
                variant="actioned"
                rows={all}
                now={now}
                onOpen={showInvoice}
              />
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}

function Filters({
  rows,
  value,
  onChange,
}: {
  rows: TrackerRow[];
  value: Record<FilterKey, string>;
  onChange: (value: Record<FilterKey, string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

  return (
    <div className="et-pop-wrap" ref={ref}>
      <button type="button" className="et-btn" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        Filters
      </button>
      {open && (
        <div className="et-pop et-filters">
          {FILTERS.map(([key, label]) => (
            <label key={key}>
              {label}
              <select value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })}>
                <option value="">All</option>
                {Array.from(new Set(rows.map((r) => r[key]).filter(Boolean)))
                  .sort()
                  .map((v) => (
                    <option key={v}>{v}</option>
                  ))}
              </select>
            </label>
          ))}
          <button type="button" className="et-link" onClick={() => onChange(NO_FILTERS)}>
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}
