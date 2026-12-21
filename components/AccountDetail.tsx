"use client";

import { CATEGORIES, type CategoryKey } from "@/lib/categories";
import type { Account, Contact } from "@/lib/directory";
import ContactTable from "./ContactTable";
import { ContractIcon, ExternalIcon, PencilIcon, ProfileIcon } from "./icons";
import { accountTag, asHref, codeNum, plural } from "./directory-utils";

export default function AccountDetail({
  account,
  copied,
  onCopy,
  onEdit,
  onToggleStatus,
  busyId,
  bodyRef,
}: {
  bodyRef?: React.RefObject<HTMLDivElement | null>;
  account: Account;
  copied: string | null;
  onCopy: (key: string, value: string) => void;
  onEdit: (opts?: { contactId?: number; addTo?: CategoryKey }) => void;
  onToggleStatus: (contact: Contact) => void;
  busyId: number | null;
}) {
  const links = [
    { label: "Contract", href: account.contractLink, icon: <ContractIcon size={17} /> },
    { label: "Company profile", href: account.profileLink, icon: <ProfileIcon size={17} /> },
    { label: "Platform", href: account.platformLink, icon: <ExternalIcon size={16} /> },
  ].filter((l) => l.href);
  const tag = accountTag(account);

  return (
    <section className="af-detail" aria-label={`${account.account || account.uid} details`}>
      <header className="af-detail-head">
        <div className="af-detail-title">
          <p className="af-detail-meta">
            UID <strong>#{account.uid}</strong> · {plural(account.contacts.length, "contact", "contacts")}
          </p>
          <div className="af-detail-name-row">
            <h2 className="af-detail-name">{account.account || "Untitled account"}</h2>
            {links.map((l) => (
              <a
                key={l.label}
                className="af-detail-link"
                href={asHref(l.href)}
                target="_blank"
                rel="noopener noreferrer"
                title={l.label}
                aria-label={l.label}
              >
                {l.icon}
              </a>
            ))}
          </div>
        </div>
        <div className="af-detail-actions">
          {account.customerType && <span className="af-tag af-tag-soft">{account.customerType}</span>}
          {tag && <span className={`af-tag af-tag-lg af-tone-${tag.tone}`}>{tag.text}</span>}
          <button type="button" className="af-square-btn" aria-label="Edit POCs" title="Edit POCs" onClick={() => onEdit()}>
            <PencilIcon size={15} />
          </button>
        </div>
      </header>

      <div className="af-detail-body" ref={bodyRef}>
        {CATEGORIES.map((cat, i) => {
          const contacts = account.contacts
            .filter((c) => c.category === cat.key)
            .sort((a, b) => codeNum(a.code) - codeNum(b.code));
          return (
            <section key={cat.key} className="af-section" aria-labelledby={`sec-${cat.key}`}>
              <div className="af-section-head">
                <span className="af-section-num">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="af-section-title" id={`sec-${cat.key}`}>
                  {cat.label}
                </h3>
                <span className="af-section-count">{plural(contacts.length, "entry", "entries")}</span>
              </div>
              <div className="af-section-body">
                {contacts.length === 0 ? (
                  <div className="af-empty">
                    <span>No contact on file for this section</span>
                    <button type="button" className="af-btn-outline" onClick={() => onEdit({ addTo: cat.key })}>
                      + Add to {cat.label}
                    </button>
                  </div>
                ) : (
                  <ContactTable
                    contacts={contacts}
                    copied={copied}
                    onCopy={onCopy}
                    onOpen={(contactId) => onEdit({ contactId })}
                    onToggleStatus={onToggleStatus}
                    busyId={busyId}
                  />
                )}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
