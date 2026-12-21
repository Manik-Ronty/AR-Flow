"use client";

import type { ReactNode } from "react";
import type { Contact } from "@/lib/directory";
import { CheckIcon, CopyIcon, LinkedInIcon, TelegramIcon, TwitterIcon } from "./icons";
import { asHref, isLeft } from "./directory-utils";

export default function ContactTable({
  contacts,
  copied,
  onCopy,
  onOpen,
  onToggleStatus,
  busyId,
}: {
  contacts: Contact[];
  copied: string | null;
  onCopy: (key: string, value: string) => void;
  /** Row click: open Edit POCs focused on this contact. */
  onOpen: (contactId: number) => void;
  /** Status pill click: flip Active <-> Left the org. */
  onToggleStatus: (contact: Contact) => void;
  busyId: number | null;
}) {
  return (
    <div className="af-table-box">
      <table className="af-table">
        <colgroup>
          <col style={{ width: "22%" }} />
          <col style={{ width: "17%" }} />
          <col style={{ width: "21%" }} />
          <col style={{ width: "10.5%" }} />
          <col style={{ width: "14%" }} />
          <col style={{ width: "6%" }} />
          <col style={{ width: "9.5%" }} />
        </colgroup>
        <thead>
          <tr>
            <th>Name</th>
            <th>Designation</th>
            <th>Email</th>
            <th>Phone</th>
            <th>Source</th>
            <th>Links</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {contacts.map((c) => {
            const left = isLeft(c);
            return (
              <tr
                key={c.id}
                className={left ? "is-left" : undefined}
                tabIndex={0}
                aria-label={`Edit ${c.name || c.email || c.code}`}
                onClick={() => onOpen(c.id)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onOpen(c.id);
                  }
                }}
              >
                <td className="af-c-name" title={c.code ? `${c.code} · ${c.name}` : c.name}>
                  {c.name || <Dash />}
                </td>
                <td title={c.designation}>{c.designation || <Dash />}</td>
                <td>
                  {c.email ? (
                    <CopyCell value={c.email} copied={copied === `${c.id}-e`} onCopy={() => onCopy(`${c.id}-e`, c.email)} label="email" />
                  ) : (
                    <Dash />
                  )}
                </td>
                <td>
                  {c.phone ? (
                    <CopyCell value={c.phone} copied={copied === `${c.id}-p`} onCopy={() => onCopy(`${c.id}-p`, c.phone)} label="phone" />
                  ) : (
                    <Dash />
                  )}
                </td>
                <td className="af-c-source" title={c.source}>
                  {c.source || <Dash />}
                </td>
                <td>
                  {c.linkedin || c.telegram || c.twitter ? (
                    <span className="af-links">
                      {c.linkedin && (
                        <SocialLink href={c.linkedin} cls="li" label="LinkedIn">
                          <LinkedInIcon size={14} />
                        </SocialLink>
                      )}
                      {c.telegram && (
                        <SocialLink href={c.telegram} cls="tg" label="Telegram">
                          <TelegramIcon size={14} />
                        </SocialLink>
                      )}
                      {c.twitter && (
                        <SocialLink href={c.twitter} cls="tw" label="Twitter">
                          <TwitterIcon size={13} />
                        </SocialLink>
                      )}
                    </span>
                  ) : (
                    <Dash />
                  )}
                </td>
                <td>
                  <button
                    type="button"
                    className={`af-status ${left ? "is-left" : "is-ok"}`}
                    title={left ? `${c.statusOrg} — click to mark Active` : "Click to mark Left the org"}
                    disabled={busyId === c.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStatus(c);
                    }}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    {busyId === c.id ? "Saving…" : left ? "Left the org" : "Active"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const Dash = () => <span className="af-dash">—</span>;

function CopyCell({ value, copied, onCopy, label }: { value: string; copied: boolean; onCopy: () => void; label: string }) {
  return (
    <span className="af-copy-cell">
      <span className="af-copy-val" title={value}>
        {value}
      </span>
      <button
        type="button"
        className={`af-copy${copied ? " is-done" : ""}`}
        aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
        title={copied ? "Copied" : `Copy ${label}`}
        onClick={(e) => {
          e.stopPropagation();
          onCopy();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
      </button>
    </span>
  );
}

function SocialLink({ href, cls, label, children }: { href: string; cls: string; label: string; children: ReactNode }) {
  return (
    <a
      className={`af-social ${cls}`}
      href={asHref(href)}
      target="_blank"
      rel="noopener noreferrer"
      title={href}
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  );
}
