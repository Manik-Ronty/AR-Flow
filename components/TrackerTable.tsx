"use client";

import { useState } from "react";
import type { TrackerRow } from "@/lib/email-tracker";
import { TBD_WITH_PC } from "@/lib/tracker-options";
import Pager from "./Pager";
import { ChatIcon } from "./icons";
import {
  amountParts,
  finalStatusTone,
  formatDate,
  invoiceStatusTone,
  istDay,
  mailState,
  type BadgeTone,
} from "./tracker-utils";

const PAGE_SIZE = 30;

/** One titled table with its own pages. Remount it (key) to go back to page 1. */
export default function TrackerTable({
  title,
  rows,
  variant,
  now,
  onOpen,
}: {
  title: string;
  rows: TrackerRow[];
  variant: "new" | "progress" | "actioned";
  now: number;
  onOpen: (id: number, activity: boolean) => void;
}) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = rows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const actioned = variant === "actioned";
  const heads = actioned
    ? ["Customer", "Amount", "Invoice date", "Due date", "Invoice status", "Customer classification", "Status"]
    : [
        "Customer",
        "Amount",
        "Age",
        "Overdue days",
        "Invoice status",
        "Customer classification",
        "Next action",
        "Next action on",
      ];

  return (
    <section className="et-group" aria-label={title}>
      <h2 className="et-group-head">
        {title} <span className="et-count">{rows.length}</span>
      </h2>
      <div className="et-table-wrap">
        <table className={`et-table${actioned ? " is-actioned" : ""}`}>
          <thead>
            <tr>
              {heads.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 && (
              <tr className="is-empty">
                <td colSpan={heads.length}>No matching invoices.</td>
              </tr>
            )}
            {pageRows.map((r) => (
              <tr
                key={r.id}
                tabIndex={0}
                aria-label={`Open invoice ${r.invoiceNumber}`}
                onClick={() => onOpen(r.id, false)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onOpen(r.id, false);
                  }
                }}
              >
                <td>
                  <div className="et-cust">
                    {variant === "progress" && <FollowUpDot row={r} />}
                    <div>
                      <p className="et-cust-name" title={r.accountName}>
                        {r.accountName || "—"}
                        {r.finalStatus === TBD_WITH_PC && (
                          <span className="et-pc" title={TBD_WITH_PC}>
                            PC
                          </span>
                        )}
                      </p>
                      <p className="et-cust-sub">
                        {r.uid != null && `UID ${r.uid} · `}
                        {r.invoiceNumber}
                      </p>
                    </div>
                  </div>
                </td>
                <td>
                  <Amount row={r} />
                </td>
                {actioned ? (
                  <>
                    <td>{formatDate(r.invoiceDate)}</td>
                    <td>{formatDate(r.dueDate)}</td>
                  </>
                ) : (
                  <>
                    <td>{r.ageDays ?? <Dash />}</td>
                    <td>{r.overdueDays == null ? <Dash /> : Math.max(0, r.overdueDays)}</td>
                  </>
                )}
                <td>
                  <Badge tone={invoiceStatusTone(r.invoiceStatus)}>{r.invoiceStatus}</Badge>
                </td>
                <td>
                  <Badge tone="neutral">{r.customerClassification}</Badge>
                </td>
                {actioned ? (
                  <td>
                    <LastCell row={r} onOpen={onOpen}>
                      <Badge tone={finalStatusTone(r.finalStatus) === "is-paid" ? "good" : "neutral"}>{r.finalStatus}</Badge>
                    </LastCell>
                  </td>
                ) : (
                  <>
                    <td>
                      {variant === "progress" && r.nextAction ? (
                        <TypePill type={r.nextAction.contactType} />
                      ) : (
                        <Dash />
                      )}
                    </td>
                    <td>
                      <LastCell row={r} onOpen={onOpen}>
                        {variant === "progress" && r.nextAction ? (
                          <span className={`et-mono${r.nextAction.dueOn < istDay(now) ? " is-late" : ""}`}>
                            {formatDate(r.nextAction.dueOn)}
                          </span>
                        ) : (
                          <Dash />
                        )}
                      </LastCell>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager
        page={safePage}
        totalPages={totalPages}
        total={rows.length}
        pageSize={PAGE_SIZE}
        noun="invoices"
        onPage={setPage}
      />
    </section>
  );
}

const Dash = () => <span className="et-dash">—</span>;

/** Text of the last column with the "open activity" button at the row's right edge. */
function LastCell({
  row,
  onOpen,
  children,
}: {
  row: TrackerRow;
  onOpen: (id: number, activity: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="et-last">
      {children}
      <button
        type="button"
        className="et-row-chat"
        title="Open activity"
        aria-label={`Open activity of ${row.invoiceNumber}`}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(row.id, true);
        }}
      >
        <ChatIcon size={16} />
      </button>
    </div>
  );
}

function FollowUpDot({ row }: { row: TrackerRow }) {
  const state = mailState(row);
  const [cls, label] =
    state === "running"
      ? ["is-run", "Follow-up started"]
      : state === "scheduled"
        ? ["is-idle", "Mail scheduled"]
        : row.stopFollowUp
          ? ["is-pause", "Follow-up paused"]
          : ["is-idle", "Mail sent, follow-up not started"];
  return <span className={`et-dot ${cls}`} role="img" aria-label={label} title={label} />;
}

function Amount({ row }: { row: TrackerRow }) {
  if (row.amount == null) return <Dash />;
  const p = amountParts(row.currency, row.amount);
  return (
    <span className="et-amt">
      <i>{p.symbol}</i>
      {p.whole}
      <small>.{p.decimals}</small>
    </span>
  );
}

export function Badge({ tone, children }: { tone: BadgeTone; children: React.ReactNode }) {
  return children ? <span className={`et-badge is-${tone}`}>{children}</span> : <Dash />;
}

export const TypePill = ({ type }: { type: string }) => (
  <span className={`et-type is-${type.toLowerCase()}`}>{type}</span>
);
