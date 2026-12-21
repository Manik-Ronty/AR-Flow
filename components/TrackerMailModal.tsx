"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { MailContact, MailDraft, MailPopupInfo, MailPreview, TrackerRow } from "@/lib/email-tracker";
import { MAX_INTERVAL_DAYS, REGIONS } from "@/lib/tracker-options";
import {
  loadMailPopupAction,
  previewMailAction,
  saveMailDraftAction,
  savePreviewBodyAction,
  sendInitialMailAction,
  startFollowUpAction,
} from "@/app/email-tracker/actions";
import Modal from "./Modal";
import { formatAmount, formatDateTime, type MailState } from "./tracker-utils";
import { useDismiss } from "./use-dismiss";

const TITLES: Record<MailState, string> = {
  unsent: "Send mail",
  scheduled: "Mail scheduled",
  idle: "Start follow-up",
  running: "Follow-up mail",
};
const LOST = "Could not reach the server. Reload the page to see what was saved.";
const split = (list: string) =>
  list
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const draftOf = (row: TrackerRow): MailDraft => ({
  email: split(row.email).join(", "),
  cc: split(row.cc).join(", "),
  mailTemplate: row.mailTemplate,
  region: row.region,
  followUpInterval: row.followUpInterval,
  paymentLinkIncluded: row.paymentLinkIncluded,
  alsoFollowUp: row.followUpTemplate !== "",
  recipientName: row.recipientName,
});

/** The invoice's next mail in two steps: set-up, then the mail itself, which can be edited before it is sent. */
export default function TrackerMailModal({
  row,
  state,
  locked,
  onClose,
  onCancelScheduled,
  onRow,
  onDone,
}: {
  row: TrackerRow;
  state: MailState;
  locked: boolean;
  onClose: () => void;
  onCancelScheduled: () => Promise<boolean>;
  /** Something was saved; the window stays open */
  onRow: (row: TrackerRow) => void;
  onDone: (row: TrackerRow, message: string) => void;
}) {
  const [draft, setDraft] = useState(() => draftOf(row));
  const [interval, setInterval] = useState(row.followUpInterval == null ? "" : String(row.followUpInterval));
  const [info, setInfo] = useState<MailPopupInfo | null>(null);
  const [preview, setPreview] = useState<MailPreview | null>(null);
  /** The edited mail; null = not edited since the preview was opened */
  const [body, setBody] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    loadMailPopupAction(row.id).then(
      (res) => {
        if (stale) return;
        if (res.ok) setInfo(res.info);
        else setError(res.error);
      },
      () => !stale && setError(LOST),
    );
    return () => {
      stale = true;
    };
  }, [row.id]);

  const first = state === "unsent" || state === "scheduled";
  const templates = info?.templates ?? [];
  const template = first ? templates.find((t) => t.code === draft.mailTemplate) : templates[0];
  const current: MailDraft = { ...draft, followUpInterval: interval.trim() === "" ? null : Number(interval) };
  const set = (edit: Partial<MailDraft>) => {
    setDraft((d) => ({ ...d, ...edit }));
    setError(null);
  };

  const dirty = body !== null || JSON.stringify(current) !== JSON.stringify(draftOf(row));
  const close = () => {
    if (busy || (dirty && !window.confirm("Discard unsaved mail changes?"))) return;
    onClose();
  };

  const problem = !draft.email
    ? "Choose at least one recipient."
    : !template
      ? "Choose a mail template."
      : !draft.region
        ? "Choose a region."
        : template.needsName && !draft.recipientName.trim()
          ? "Enter the recipient name."
          : null;

  async function attempt(work: () => Promise<string | null>) {
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      setError(await work());
    } catch {
      setError(LOST);
    }
    setBusy(false);
  }

  const openPreview = () =>
    attempt(async () => {
      const res = await previewMailAction(row.id, current);
      if (!res.ok) return res.error;
      setPreview(res.preview);
      return null;
    });

  /** Saves the set-up and the edited mail, then runs the next step if there is one. Resolves to an error or null. */
  const save = (next?: "send" | "start") =>
    attempt(async () => {
      let res = await saveMailDraftAction(row.id, current);
      if (!res.ok) return res.error;
      onRow(res.row);
      if (body !== null) {
        res = await savePreviewBodyAction(row.id, body);
        if (!res.ok) return res.error;
        setBody(null);
        onRow(res.row);
      }
      if (next === "send") {
        const sent = await sendInitialMailAction(row.id);
        if (!sent.ok) return sent.error;
        onDone(sent.row, sent.pendingWindow ? `Mail scheduled · ${sent.pendingWindow}` : "Mail sent.");
        return null;
      }
      if (next === "start") {
        res = await startFollowUpAction(row.id);
        if (!res.ok) return res.error;
      }
      onDone(res.row, next ? "Follow-up started." : "Mail saved.");
      return null;
    });

  const to = split(draft.email);
  const cc = split(draft.cc);

  return (
    <Modal
      title={TITLES[state]}
      subtitle={[row.invoiceNumber, row.accountName, formatAmount(row.currency, row.amount)].filter(Boolean).join(" · ")}
      onClose={close}
      autoFocus={false}
    >
      <div className="et-mail">
        {preview ? (
          <div className="et-mail-body">
            <Compose preview={preview} html={body ?? preview.html} onEdit={setBody} />
          </div>
        ) : (
          <div className="et-mail-body">
            {state === "scheduled" && (
              <div className="et-banner is-blue">
                <span>This mail is scheduled and has not been sent.</span>
                <button
                  type="button"
                  className="et-btn"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const ok = await onCancelScheduled();
                    setBusy(false);
                    if (ok) onClose();
                  }}
                >
                  Cancel scheduled mail
                </button>
              </div>
            )}

            <section className="et-mail-card">
              <h3>
                Recipients
                <em>
                  {to.length} to · {cc.length} cc
                </em>
              </h3>
              <div className="et-mail-pair">
                <Recipients
                  label="Send to"
                  value={to}
                  taken={cc}
                  takenLabel="in Cc"
                  contacts={info?.contacts ?? null}
                  onChange={(v) => set({ email: v.join(", ") })}
                />
                <Recipients
                  label="Cc"
                  value={cc}
                  taken={to}
                  takenLabel="in To"
                  contacts={info?.contacts ?? null}
                  onChange={(v) => set({ cc: v.join(", ") })}
                />
              </div>
              {info?.contacts.length === 0 && (
                <p className="et-hint">
                  This account has no contacts with an email.{" "}
                  {row.uid != null && <Link href={`/directory?uid=${row.uid}`}>Add them in the Directory</Link>}
                </p>
              )}
              {template?.needsName && (
                <label>
                  Recipient name
                  <input value={draft.recipientName} maxLength={255} onChange={(e) => set({ recipientName: e.target.value })} />
                </label>
              )}
            </section>

            <section className="et-mail-card">
              <h3>Mail template &amp; region</h3>
              <div className="et-mail-pair is-template">
                <label>
                  Template
                  {first ? (
                    <select
                      value={template ? draft.mailTemplate : ""}
                      disabled={!info}
                      onChange={(e) => {
                        set({ mailTemplate: e.target.value });
                        setBody(null);
                      }}
                    >
                      <option value="">{info ? "Choose a template…" : "Loading…"}</option>
                      {templates.map((t) => (
                        <option key={t.code} value={t.code}>
                          {t.label || t.code}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input readOnly value={info ? template?.label || template?.code || "Not found" : "Loading…"} />
                  )}
                </label>
                <label>
                  Region
                  <select value={draft.region} onChange={(e) => set({ region: e.target.value })}>
                    <option value="">Choose…</option>
                    {REGIONS.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            <section className="et-mail-card">
              <h3>Options</h3>
              <Toggle
                label="Include payment link"
                checked={draft.paymentLinkIncluded}
                onChange={(on) => {
                  set({ paymentLinkIncluded: on });
                  setBody(null);
                }}
              />
              {first && (
                <Toggle
                  label="Also start follow-up"
                  hint="Follow-ups begin after the first mail"
                  checked={draft.alsoFollowUp}
                  onChange={(on) => set({ alsoFollowUp: on })}
                />
              )}
            </section>

            {(!first || draft.alsoFollowUp) && (
              <section className="et-mail-card">
                <h3>
                  Follow-up
                  {state === "running" && row.nextMailTimestamp && <em>Next mail {formatDateTime(row.nextMailTimestamp)}</em>}
                </h3>
                <label>
                  Interval (business days)
                  <input
                    type="number"
                    min={1}
                    max={MAX_INTERVAL_DAYS}
                    step={1}
                    placeholder={info ? `Auto: ${info.autoInterval}` : "Auto"}
                    value={interval}
                    onChange={(e) => setInterval(e.target.value)}
                  />
                </label>
              </section>
            )}
          </div>
        )}

        {error && (
          <p className="et-banner is-error" role="alert">
            {error}
          </p>
        )}
        <footer className="et-mail-foot">
          <button
            type="button"
            className="et-btn is-ghost"
            disabled={busy}
            onClick={preview ? () => (setPreview(null), setError(null)) : close}
          >
            {preview ? "Back" : "Cancel"}
          </button>
          <span />
          <button type="button" className="et-btn" disabled={busy || !info} onClick={() => save()}>
            Save
          </button>
          {!preview && (
            <button type="button" className="et-btn is-primary" disabled={busy || !info} onClick={openPreview}>
              Preview
            </button>
          )}
          {preview && state === "unsent" && (
            <button type="button" className="et-btn is-send" disabled={busy || locked} onClick={() => save("send")}>
              {busy ? "Sending…" : "Send Mail"}
            </button>
          )}
          {preview && state === "idle" && (
            <button type="button" className="et-btn is-start" disabled={busy || locked} onClick={() => save("start")}>
              Start Follow Up
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className={`et-toggle${checked ? " is-on" : ""}`}>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

const FRAME_STYLE = "<style>body{margin:14px;font:14px/1.5 Arial,sans-serif;color:#202124;background:#fff;outline:none}</style>";

/** The mail as the customer will see it. Shown in a sandboxed frame, so nothing inside the mail can run. */
function Compose({ preview, html, onEdit }: { preview: MailPreview; html: string; onEdit: (html: string) => void }) {
  // Set once: rewriting the frame on every key press would move the cursor.
  const [initial] = useState(html);
  const editRef = useRef(onEdit);
  useEffect(() => {
    editRef.current = onEdit;
  });

  return (
    <div className="et-compose">
      <p>
        <span>To</span> {preview.to}
      </p>
      {preview.cc && (
        <p>
          <span>Cc</span> {preview.cc}
        </p>
      )}
      <p>
        <span>Subject</span> <b>{preview.subject}</b>
      </p>
      <iframe
        title="Mail body"
        sandbox="allow-same-origin"
        srcDoc={`<!doctype html><html><head>${FRAME_STYLE}</head><body>${initial}</body></html>`}
        onLoad={(e) => {
          const page = e.currentTarget.contentDocument?.body;
          if (!page || page.isContentEditable) return;
          page.contentEditable = "true";
          page.addEventListener("input", () => editRef.current(page.innerHTML));
        }}
      />
    </div>
  );
}

/** Multi-select of the account's contacts. */
function Recipients({
  label,
  value,
  taken,
  takenLabel,
  contacts,
  onChange,
}: {
  label: string;
  value: string[];
  /** Addresses already used in the other field */
  taken: string[];
  takenLabel: string;
  contacts: MailContact[] | null;
  onChange: (emails: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useDismiss(open, () => setOpen(false));

  const has = (list: string[], email: string) => list.some((x) => same(x, email));
  const toggle = (email: string) =>
    onChange(has(value, email) ? value.filter((x) => !same(x, email)) : [...value, email]);
  const nameOf = (email: string) => contacts?.find((c) => same(c.email, email))?.name || email;

  const q = query.trim().toLowerCase();
  const matches = (contacts ?? []).filter(
    (c) => !q || [c.name, c.email, c.designation, c.category].join(" ").toLowerCase().includes(q),
  );
  const groups = Array.from(new Set(matches.map((c) => c.category)));

  return (
    <div className="et-rcp" ref={ref}>
      <span>{label}</span>
      <div className={`et-rcp-box${open ? " is-open" : ""}`}>
        {value.map((email) => (
          <span key={email} className="et-rcp-chip" title={email}>
            <span>{nameOf(email)}</span>
            <button type="button" aria-label={`Remove ${email} from ${label}`} onClick={() => toggle(email)}>
              ×
            </button>
          </span>
        ))}
        <button
          type="button"
          className="et-rcp-open"
          aria-expanded={open}
          aria-label={`Choose recipients: ${label}`}
          onClick={() => setOpen((v) => !v)}
        >
          {value.length === 0 && (label === "Cc" ? "Add Cc (optional)…" : "Choose recipients…")}
        </button>
      </div>
      {open && (
        <div className="et-rcp-pop">
          <input
            autoFocus
            aria-label={`Search contacts for ${label}`}
            placeholder="Search name, email, designation…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="et-rcp-list">
            {groups.map((g) => {
              const people = matches.filter((c) => c.category === g);
              const free = people.filter((c) => !has(value, c.email) && !has(taken, c.email));
              return (
                <div key={g}>
                  <p className="et-rcp-group">
                    {g} · {people.length}
                    <button
                      type="button"
                      className="et-link"
                      disabled={!free.length}
                      onClick={() => onChange([...value, ...free.map((c) => c.email)])}
                    >
                      Select all
                    </button>
                  </p>
                  {people.map((c) => {
                    const used = has(taken, c.email);
                    return (
                      <label key={c.email} className="et-rcp-row">
                        <input type="checkbox" checked={has(value, c.email)} disabled={used} onChange={() => toggle(c.email)} />
                        <span>
                          <b>{c.name || c.email}</b>
                          <small>{[c.email, c.designation].filter(Boolean).join(" · ")}</small>
                        </span>
                        {used && <em>{takenLabel}</em>}
                      </label>
                    );
                  })}
                </div>
              );
            })}
            {!matches.length && <p className="et-hint">{contacts === null ? "Loading contacts…" : "No match"}</p>}
          </div>
          <p className="et-rcp-foot">
            {value.length} selected
            <span>
              <button type="button" className="et-link" onClick={() => onChange([])}>
                Clear
              </button>
              <button type="button" className="et-link" onClick={() => setOpen(false)}>
                Done
              </button>
            </span>
          </p>
        </div>
      )}
    </div>
  );
}
