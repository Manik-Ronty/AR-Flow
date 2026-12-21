"use client";

import { useState } from "react";
import type { PocAction, PocActionEdit } from "@/lib/email-tracker";
import { POC_SECTIONS, POC_STATUSES } from "@/lib/tracker-options";
import { TypePill } from "./TrackerTable";
import { ChevronRight } from "./icons";
import { asHref } from "./directory-utils";
import { formatDate, formatDateTime, personName, pocStatusTone } from "./tracker-utils";

type Props = {
  today: string;
  busy: string | null;
  drafts: Record<number, string>;
  onDraft: (id: number, text: string) => void;
  onSave: (id: number, edit: PocActionEdit) => void;
};

/** Contacts of the invoice in three sections: billing, alternate and CXO. */
export default function TrackerPocs({ pocs, failed, ...rest }: Props & { pocs: PocAction[] | null; failed: boolean }) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  return (
    <div className="et-sections">
      {POC_SECTIONS.map(({ title, prefixes }, i) => {
        const list = pocs?.filter((p) => p.pocCode && prefixes.includes(p.pocCode[0].toUpperCase()));
        const open = !closed[title];
        return (
          <section key={title} className="et-acc">
            <h3>
              <button
                type="button"
                className="et-acc-head"
                aria-expanded={open}
                onClick={() => setClosed((c) => ({ ...c, [title]: open }))}
              >
                <span className="et-acc-num">0{i + 1}</span>
                {title}
                {list && (
                  <span className="et-acc-count">
                    {list.length} {list.length === 1 ? "entry" : "entries"}
                  </span>
                )}
                <ChevronRight size={16} />
              </button>
            </h3>
            {open && (
              <div className="et-acc-body">
                {list?.length ? (
                  <table className="et-poc-table">
                    <thead>
                      <tr>
                        <th scope="col">POC</th>
                        <th scope="col">Source</th>
                        <th scope="col">Comment due on</th>
                        <th scope="col">Status</th>
                        <th scope="col">Comment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((p) => (
                        <PocRow key={p.id} poc={p} {...rest} />
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="et-empty">
                    {list ? "No contacts for this section." : failed ? "Could not load contacts." : "Loading contacts…"}
                  </p>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function PocRow({ poc: p, today, busy, drafts, onDraft, onSave }: Props & { poc: PocAction }) {
  const options = POC_STATUSES[p.contactType.toLowerCase()] ?? [];
  const known = !p.status || options.includes(p.status);
  const text = drafts[p.id] ?? p.comment;
  const changed = text.trim() !== p.comment;
  const late = p.dueOn !== null && p.dueOn < today && !p.comment;
  const who = p.name || p.pocCode;
  const saving = busy === `poc-${p.id}`;
  const social = !["email", "phone"].includes(p.contactType.toLowerCase());

  return (
    <tr>
      <td>
        <p className="et-poc-name">
          {p.name || "—"} <TypePill type={p.contactType} />
        </p>
        {p.value && social ? (
          <a className="et-poc-value is-link" href={asHref(p.value)} target="_blank" rel="noopener noreferrer">
            {p.value}
          </a>
        ) : (
          <span className="et-poc-value">{p.value || "—"}</span>
        )}
      </td>
      <td>{p.pocCode[0].toUpperCase() === "L" ? "Website contact" : p.source || "—"}</td>
      <td className={`et-mono${late ? " is-late" : ""}`}>
        {formatDate(p.dueOn)}
        {late && <small>overdue</small>}
      </td>
      <td>
        <div className="et-poc-status">
          <span className={`et-poc-dot is-${known ? pocStatusTone(p.status) || "none" : "warn"}`} />
          <select
            aria-label={`Status of ${who} (${p.contactType})`}
            value={p.status}
            disabled={busy !== null}
            onChange={(e) => onSave(p.id, { status: e.target.value })}
          >
            <option value="">— Select —</option>
            {!known && <option value={p.status}>{p.status} (current, not in list)</option>}
            {options.map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        </div>
      </td>
      <td>
        <div className="et-poc-comment">
          <textarea
            rows={1}
            aria-label={`Comment on ${who} (${p.contactType})`}
            placeholder="Add a comment…"
            maxLength={5000}
            value={text}
            onChange={(e) => onDraft(p.id, e.target.value)}
          />
          <button
            type="button"
            className="et-btn is-primary"
            disabled={busy !== null || !changed}
            onClick={() => onSave(p.id, { comment: text })}
          >
            {saving ? "…" : "Save"}
          </button>
        </div>
        {p.comment && (
          <p className="et-hint">
            Last updated {formatDateTime(p.updatedAt)}
            {p.userName && ` · ${personName(p.userName)}`}
          </p>
        )}
      </td>
    </tr>
  );
}
