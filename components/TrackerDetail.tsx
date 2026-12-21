"use client";

import { useEffect, useState, type CSSProperties } from "react";
import type { PocAction, PocActionEdit, TrackerComment, TrackerRow } from "@/lib/email-tracker";
import { FINAL_STATUSES, SNOOZE_PREFIX, isFinalized } from "@/lib/tracker-options";
import {
  addCommentAction,
  cancelScheduledMailAction,
  clearSnoozeAction,
  loadInvoicePanelsAction,
  setFinalStatusAction,
  setSnoozeAction,
  stopFollowUpAction,
  updatePocActionAction,
  type TrackerResult,
} from "@/app/email-tracker/actions";
import TrackerActivity from "./TrackerActivity";
import TrackerMailModal from "./TrackerMailModal";
import TrackerPocs from "./TrackerPocs";
import { Badge } from "./TrackerTable";
import { ChatIcon, SlidersIcon } from "./icons";
import {
  finalStatusTone,
  formatAmount,
  formatDate,
  formatDay,
  invoiceStatusTone,
  istDay,
  mailState,
  personName,
} from "./tracker-utils";
import { useDismiss } from "./use-dismiss";

type RowResult = TrackerResult<{ row: TrackerRow }>;

/** One invoice, full page. Mounted with key={row.id}, so drafts never leak from one invoice to another. */
export default function TrackerDetail({
  row,
  now,
  userEmail,
  activityOpen,
  backLabel,
  onRow,
  onBack,
  onDirtyChange,
}: {
  row: TrackerRow;
  now: number;
  userEmail: string;
  activityOpen: boolean;
  backLabel: string;
  /** Replace this row in the list with the freshly saved one. */
  onRow: (row: TrackerRow) => void;
  onBack: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [activity, setActivity] = useState(activityOpen);
  const [activityWidth, setActivityWidth] = useState(460);
  const [mailOpen, setMailOpen] = useState(false);
  const [finalDraft, setFinalDraft] = useState<string | null>(null);
  const [newComment, setNewComment] = useState("");
  const [pocDrafts, setPocDrafts] = useState<Record<number, string>>({});
  const [comments, setComments] = useState<TrackerComment[] | null>(null);
  const [pocs, setPocs] = useState<PocAction[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const finalValue = finalDraft ?? row.finalStatus;
  const finalChanged = finalValue !== row.finalStatus;
  const pocDirty = pocs?.some((p) => pocDrafts[p.id] !== undefined && pocDrafts[p.id].trim() !== p.comment) ?? false;
  const dirty = finalChanged || newComment.trim() !== "" || pocDirty;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  // Load the panels on open, and again after each saved change (it may have added an activity line).
  useEffect(() => {
    let stale = false;
    loadInvoicePanelsAction(row.invoiceNumber).then(
      (res) => {
        if (stale) return;
        if (!res.ok) return setLoadError(res.error);
        setLoadError(null);
        setComments(res.comments);
        setPocs(res.pocActions);
      },
      () => !stale && setLoadError("Could not load this invoice's activity and contacts. Check your connection."),
    );
    return () => {
      stale = true;
    };
  }, [row]);

  // "Saved" messages go away on their own; errors stay until dismissed.
  useEffect(() => {
    if (!message?.ok) return;
    const t = window.setTimeout(() => setMessage(null), 3000);
    return () => window.clearTimeout(t);
  }, [message]);

  /** Runs one action. On failure shows the error, leaves everything unchanged and returns false. */
  async function act<T>(key: string, call: () => Promise<TrackerResult<T>>, okText: string, done: (res: T) => void) {
    setBusy(key);
    setMessage(null);
    try {
      const res = await call();
      if (!res.ok) {
        setMessage({ ok: false, text: res.error });
        return false;
      }
      done(res);
      setMessage({ ok: true, text: okText });
      return true;
    } catch {
      setMessage({ ok: false, text: "Could not reach the server. Nothing was confirmed as saved; reload to check." });
      return false;
    } finally {
      setBusy(null);
    }
  }
  const actRow = (key: string, call: () => Promise<RowResult>, okText: string) =>
    act(key, call, okText, (res) => onRow(res.row));

  const saveFinal = async () => {
    const ok = await actRow("final", () => setFinalStatusAction(row.id, finalValue), "Final status saved.");
    if (ok) setFinalDraft(null);
  };
  const sendComment = () => {
    if (busy || !newComment.trim()) return;
    act("comment", () => addCommentAction(row.invoiceNumber, newComment), "Comment added.", (res) => {
      setComments(res.comments);
      setNewComment("");
    });
  };
  const savePoc = (id: number, edit: PocActionEdit) =>
    act(`poc-${id}`, () => updatePocActionAction(row.id, id, edit), edit.status === undefined ? "Comment saved." : "Status saved.", (res) => {
      setPocs((list) => list && list.map((p) => (p.id === id ? { ...p, ...trimmed(edit) } : p)));
      if (edit.comment !== undefined) {
        setPocDrafts((d) => {
          const rest = { ...d };
          delete rest[id];
          return rest;
        });
      }
      onRow(res.row);
    });

  const state = mailState(row);
  const locked = isFinalized(row.finalStatus);
  const lockTitle = locked ? `Final status is "${row.finalStatus}". Set it to blank to use this.` : undefined;
  const late = !row.isActioned && (row.overdueDays ?? 0) > 0;
  const note =
    state === "running"
      ? (["is-run", "Follow-up started"] as const)
      : state === "scheduled"
        ? (["is-run", "Mail scheduled"] as const)
        : state === "idle" && row.stopFollowUp && !locked
          ? (["is-pause", "Follow-up paused"] as const)
          : null;

  return (
    <div
      className={`et-invoice${activity ? " has-activity" : ""}`}
      style={{ "--activity-w": `${activityWidth}px` } as CSSProperties}
    >
      <div className="et-invoice-main">
        <button type="button" className="et-link et-back" onClick={onBack}>
          ← {backLabel}
        </button>

        <header className="et-card">
          {note && (
            <p className={`et-fu-note ${note[0]}`}>
              <span />
              {note[1]}
            </p>
          )}
          <div className="et-card-top">
            <div>
              <p className="et-meta">
                {row.invoiceNumber}
                {row.uid != null && ` · UID ${row.uid}`}
              </p>
              <h2 className="et-name">{row.accountName || "Untitled account"}</h2>
              <p className="et-badges">
                {row.customerClassification && <Badge tone="warn">Customer : {row.customerClassification}</Badge>}
                {row.invoiceStatus && (
                  <Badge tone={invoiceStatusTone(row.invoiceStatus)}>Invoice status: {row.invoiceStatus}</Badge>
                )}
              </p>
            </div>
            <div className="et-amount">
              <p className="et-amount-main">{formatAmount(row.currency, row.amount)}</p>
              {row.amountExclGstInr != null && (
                <p className="et-amount-sub">{formatAmount("INR", row.amountExclGstInr)} · excl. GST</p>
              )}
              <p className={`et-amount-due${late ? " is-late" : ""}`}>
                Due {formatDate(row.dueDate)}
              </p>
            </div>
          </div>

          <div className="et-card-bottom">
            <div className="et-statuses">
              <label>
                Final status
                <select
                  className={`et-select ${finalStatusTone(finalValue)}`}
                  value={finalValue}
                  disabled={busy !== null}
                  onChange={(e) => setFinalDraft(e.target.value)}
                >
                  <option value="">— Not finalized —</option>
                  {withCurrent(FINAL_STATUSES, row.finalStatus).map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
              </label>
              <button type="button" className="et-btn is-primary" disabled={busy !== null || !finalChanged} onClick={saveFinal}>
                {busy === "final" ? "Saving…" : "Save"}
              </button>
            </div>

            <div className="et-actions">
              <button
                type="button"
                className={`et-icon-btn${activity ? " is-on" : ""}`}
                aria-label="Activity"
                title="Activity"
                aria-pressed={activity}
                onClick={() => setActivity((v) => !v)}
              >
                <ChatIcon size={16} />
              </button>
              <Snooze
                key={row.snoozeTill ?? ""}
                row={row}
                today={istDay(now)}
                busy={busy !== null}
                latest={comments?.findLast((c) => c.text.startsWith(SNOOZE_PREFIX))}
                canFollowUp={!locked && (state === "idle" || state === "running")}
                onSet={(date, comment, followUp) =>
                  actRow("snooze", () => setSnoozeAction(row.id, date, comment, followUp), "Snooze set.")
                }
                onClear={() => actRow("snooze", () => clearSnoozeAction(row.id), "Snooze cleared.")}
              />
              <div className="et-mail-cluster">
                {state === "running" ? (
                  <button
                    type="button"
                    className="et-btn is-pause"
                    disabled={busy !== null}
                    onClick={() => {
                      if (!window.confirm("Pause follow-up for this invoice?")) return;
                      actRow("pause", () => stopFollowUpAction(row.id), "Follow-up paused.");
                    }}
                  >
                    {busy === "pause" ? "Pausing…" : "Pause Follow Up"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`et-btn ${state === "unsent" ? "is-send" : state === "idle" ? "is-start" : "is-mail"}`}
                    disabled={busy !== null || locked}
                    title={lockTitle}
                    onClick={() => setMailOpen(true)}
                  >
                    {state === "scheduled" ? "⏰ Mail scheduled" : state === "idle" ? "Start Follow Up" : "Send Mail"}
                  </button>
                )}
                {(state === "running" || state === "idle") && (
                  <button
                    type="button"
                    className="et-mail-settings"
                    aria-label="Follow-up mail settings"
                    title="Follow-up mail settings"
                    onClick={() => setMailOpen(true)}
                  >
                    <SlidersIcon size={12} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </header>

        {loadError && (
          <p className="et-banner is-error" role="alert">
            {loadError}
          </p>
        )}

        <TrackerPocs
          pocs={pocs}
          failed={loadError !== null}
          today={istDay(now)}
          busy={busy}
          drafts={pocDrafts}
          onDraft={(id, text) => setPocDrafts((d) => ({ ...d, [id]: text }))}
          onSave={savePoc}
        />
      </div>

      {activity && (
        <>
          <div
            className="et-resize"
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize activity panel"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              setActivityWidth(Math.min(720, Math.max(320, document.documentElement.clientWidth - e.clientX)));
            }}
          />
          <TrackerActivity
            row={row}
            now={now}
            userEmail={userEmail}
            comments={comments}
            failed={loadError !== null}
            text={newComment}
            busy={busy}
            onText={setNewComment}
            onSend={sendComment}
            onClose={() => setActivity(false)}
          />
        </>
      )}

      {mailOpen && (
        <TrackerMailModal
          row={row}
          state={state}
          locked={locked}
          onClose={() => setMailOpen(false)}
          onCancelScheduled={() => actRow("cancel", () => cancelScheduledMailAction(row.id), "Scheduled mail cancelled.")}
          onRow={onRow}
          onDone={(fresh, text) => {
            onRow(fresh);
            setMessage({ ok: true, text });
            setMailOpen(false);
          }}
        />
      )}

      {message && (
        <div className={`af-toast et-toast${message.ok ? "" : " is-error"}`} role={message.ok ? "status" : "alert"}>
          {message.text}
          {!message.ok && (
            <button type="button" aria-label="Dismiss" onClick={() => setMessage(null)}>
              ×
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const trimmed = (edit: PocActionEdit): PocActionEdit =>
  Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, v.trim()]));

/** Keeps a stored value that isn't in the list visible instead of silently showing another option. */
function withCurrent(options: readonly string[], current: string): string[] {
  return !current || options.includes(current) ? [...options] : [...options, current];
}

function Snooze({
  row,
  today,
  busy,
  latest,
  canFollowUp,
  onSet,
  onClear,
}: {
  row: TrackerRow;
  today: string;
  busy: boolean;
  latest: TrackerComment | undefined;
  /** Before the first mail there is no follow-up to start or pause. */
  canFollowUp: boolean;
  onSet: (date: string, comment: string, followUp?: boolean) => Promise<boolean>;
  onClear: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(row.isSnoozed && row.snoozeTill ? istDay(Date.parse(row.snoozeTill)) : "");
  const [comment, setComment] = useState("");
  const running = row.startFollowUp && !row.stopFollowUp;
  const [followUp, setFollowUp] = useState(running);
  const ref = useDismiss(open, () => setOpen(false));

  return (
    <div className="et-pop-wrap" ref={ref}>
      <button
        type="button"
        className={`et-btn is-snooze${row.isSnoozed ? " is-on" : ""}`}
        aria-expanded={open}
        onClick={() => {
          setFollowUp(running);
          setOpen((v) => !v);
        }}
      >
        {row.isSnoozed ? `Snoozed Till ${formatDay(row.snoozeTill)}` : "Snooze"}
      </button>
      {open && (
        <form
          className="et-pop et-snooze"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onSet(date, comment, canFollowUp ? followUp : undefined)) {
              setComment("");
              setOpen(false);
            }
          }}
        >
          <p className="et-snooze-latest">
            {latest ? (
              <>
                <b>{personName(latest.userName)}</b> · {formatDay(latest.createdAt)}
                <br />
                {latest.text.slice(SNOOZE_PREFIX.length)}
              </>
            ) : (
              <i>No snooze comments yet</i>
            )}
          </p>
          <input type="date" aria-label="Snooze till" min={today} required value={date} onChange={(e) => setDate(e.target.value)} />
          <textarea
            aria-label="Snooze comment"
            placeholder="Why is this being snoozed?"
            maxLength={4900}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <p className="et-hint">Comment required to Set.</p>
          {canFollowUp && (
            <label className="et-check">
              <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} />
              Also start follow-up
            </label>
          )}
          <div className="et-pop-row">
            <button
              type="button"
              className="et-btn"
              disabled={busy || !row.snoozeTill}
              onClick={async () => {
                if (await onClear()) {
                  setDate("");
                  setOpen(false);
                }
              }}
            >
              Clear
            </button>
            <button type="submit" className="et-btn is-snooze is-on" disabled={busy || !date || !comment.trim()}>
              Set
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
