"use client";

import { useEffect, useRef } from "react";
import type { TrackerComment, TrackerRow } from "@/lib/email-tracker";
import { SYSTEM_USER, isSystemUser } from "@/lib/tracker-options";
import { CheckIcon } from "./icons";
import { activityTone, formatDateTime, personName } from "./tracker-utils";

const COLORS = ["#A1761B", "#2563AB", "#1F7A40", "#C23B3B", "#7A5AE0", "#3A3A3A", "#A8611A", "#1A5FA8"];
const colorOf = (name: string) => COLORS[Array.from(name).reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

/** Right-hand panel: the invoice's comments and automatic events, oldest first. */
export default function TrackerActivity({
  row,
  now,
  userEmail,
  comments,
  failed,
  text,
  busy,
  onText,
  onSend,
  onClose,
}: {
  row: TrackerRow;
  now: number;
  userEmail: string;
  comments: TrackerComment[] | null;
  failed: boolean;
  text: string;
  busy: string | null;
  onText: (text: string) => void;
  onSend: () => void;
  onClose: () => void;
}) {
  const feedRef = useRef<HTMLDivElement>(null);
  // Keep the newest entry in view.
  useEffect(() => {
    feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight });
  }, [comments]);

  return (
    <aside className="et-activity" aria-label="Activity">
      <header className="et-activity-head">
        <div>
          <h2>Activity</h2>
          <p>
            {row.accountName} · {row.invoiceNumber}
          </p>
        </div>
        <button type="button" className="et-icon-btn" aria-label="Close activity" onClick={onClose}>
          ×
        </button>
      </header>

      <div className="et-feed" ref={feedRef}>
        {comments === null && <p className="et-feed-empty">{failed ? "Could not load activity." : "Loading activity…"}</p>}
        {comments?.length === 0 && <p className="et-feed-empty">No activity yet.</p>}
        {comments?.map((c) =>
          isSystemUser(c.userName) ? (
            <p key={c.id} className={`et-event ${activityTone(c.text)}`}>
              <span>
                <CheckIcon size={12} />
                {c.text.replace(/^Final status set to /, "")}
                <small>
                  {c.userName !== SYSTEM_USER && ` · ${personName(c.userName.slice(SYSTEM_USER.length + 3))}`} ·{" "}
                  {formatDateTime(c.createdAt, now)}
                </small>
              </span>
            </p>
          ) : (
            <Message key={c.id} comment={c} now={now} mine={c.userName.toLowerCase() === userEmail.toLowerCase()} />
          ),
        )}
      </div>

      <form
        className="et-composer"
        onSubmit={(e) => {
          e.preventDefault();
          onSend();
        }}
      >
        <textarea
          aria-label="New comment"
          placeholder="Write a comment…"
          maxLength={5000}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            // isComposing: Enter that picks a suggestion of an input-method keyboard isn't "send"
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSend();
            }
          }}
        />
        <div>
          <span>Enter to send · Shift+Enter for a new line</span>
          <button type="submit" disabled={busy !== null || !text.trim()}>
            {busy === "comment" ? "Sending…" : "Send"}
          </button>
        </div>
      </form>
    </aside>
  );
}

function Message({ comment: c, now, mine }: { comment: TrackerComment; now: number; mine: boolean }) {
  const name = personName(c.userName);
  return (
    <div className={`et-msg${mine ? " is-mine" : ""}`}>
      <span className="et-avatar" style={{ background: colorOf(name) }} title={c.userName} aria-hidden="true">
        {initials(name)}
      </span>
      <div>
        <p className="et-msg-name">{name}</p>
        <p className="et-bubble">{c.text}</p>
        <p className="et-msg-time">{formatDateTime(c.createdAt, now)}</p>
      </div>
    </div>
  );
}
