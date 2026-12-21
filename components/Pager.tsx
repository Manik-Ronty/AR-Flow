"use client";

import { ChevronLeft, ChevronRight } from "./icons";

/** Docked below the scrolling list. Renders nothing when everything fits on one page. */
export default function Pager({
  page,
  totalPages,
  total,
  pageSize,
  onPage,
  noun = "accounts",
}: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPage: (page: number) => void;
  noun?: string;
}) {
  if (total <= pageSize) return null;
  const start = (page - 1) * pageSize;
  const go = (p: number) => onPage(Math.min(Math.max(1, p), totalPages));

  return (
    <footer className="af-list-foot">
      <p className="af-range">
        {start + 1}–{Math.min(start + pageSize, total)} of {total} {noun}
      </p>
      <nav className="af-pager" aria-label="Pagination">
        <button type="button" className="af-page-btn af-page-btn-text" disabled={page <= 1} onClick={() => go(page - 1)}>
          <ChevronLeft size={13} />
          Prev
        </button>
        <span className="af-page-label" aria-live="polite">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          className="af-page-btn af-page-btn-text"
          disabled={page >= totalPages}
          onClick={() => go(page + 1)}
        >
          Next
          <ChevronRight size={13} />
        </button>
      </nav>
    </footer>
  );
}
