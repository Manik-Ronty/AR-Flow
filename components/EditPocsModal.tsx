"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { CATEGORIES, CONTACT_STATUSES, type CategoryKey } from "@/lib/categories";
import type { Account } from "@/lib/directory";
import { addAccountAction, saveAccountEditsAction } from "@/app/directory/actions";
import { AccountFields } from "./FormParts";
import {
  accountToDraft,
  codeNum,
  collectNewContacts,
  contactToDraft,
  draftToEdit,
  draftToMeta,
  emptyAccountDraft,
  emptyContactDraft,
  hasIdentity,
  initialsOf,
  isBlankDraft,
  isLeft,
  sameContact,
  sameMeta,
  type AccountDraft,
  type ContactDraft,
} from "./directory-utils";

type Channel = "linkedin" | "telegram" | "twitter";
const CHANNELS: { key: Channel; label: string; placeholder: string }[] = [
  { key: "linkedin", label: "LinkedIn", placeholder: "https://www.linkedin.com/in/…" },
  { key: "telegram", label: "Telegram", placeholder: "https://t.me/… or @handle" },
  { key: "twitter", label: "Twitter", placeholder: "https://x.com/… or @handle" },
];

const STATUS_LABEL: Record<string, string> = {
  Active: "Active",
  "Left the Org.": "Left the Org.",
  "Incorrect Contact": "Incorrect",
};

type Tab = "all" | CategoryKey;
const TAB_LABEL: Record<CategoryKey, string> = {
  billing: "Billing",
  alternate: "Alternate",
  cxo: "CXO",
  website: "Website",
};

/**
 * One side panel, two modes:
 *  - with `account`  → "Edit account & POCs"
 *  - without         → "Add User POC" (new UID + its contacts)
 * Edit account & POCs — side panel. Left: contacts grouped by section (tabs filter).
 * Right: the selected contact's form, or the account details form. One Save for everything.
 */
export default function EditPocsModal({
  account,
  focusContactId,
  addToCategory,
  datalists,
  onClose,
  onSaved,
}: {
  account?: Account;
  focusContactId?: number;
  addToCategory?: CategoryKey;
  datalists: { companyStatus: string[]; customerType: string[] };
  onClose: () => void;
  onSaved: (account: Account) => void;
}) {
  const isAdd = !account;
  const originalMeta = useMemo(() => (account ? accountToDraft(account) : emptyAccountDraft()), [account]);
  const originals = useMemo(
    () => new Map((account?.contacts ?? []).map((c) => [c.id, contactToDraft(c)])),
    [account],
  );

  const [meta, setMeta] = useState<AccountDraft>(originalMeta);
  const [contacts, setContacts] = useState<ContactDraft[]>(() => {
    if (!account) return [emptyContactDraft(addToCategory ?? CATEGORIES[0].key)];
    const existing = account.contacts.map(contactToDraft).sort((a, b) => codeNum(a.code) - codeNum(b.code));
    return addToCategory ? [...existing, emptyContactDraft(addToCategory)] : existing;
  });
  const [selected, setSelected] = useState<string | "account">(() => {
    if (!account) return "__new__";
    if (focusContactId != null) return `c-${focusContactId}`;
    if (addToCategory) return "__new__";
    return account.contacts.length ? `c-${[...account.contacts].sort((a, b) => codeNum(a.code) - codeNum(b.code))[0].id}` : "account";
  });
  const [showDetails, setShowDetails] = useState(true); // add mode: account details panel
  const [tab, setTab] = useState<Tab>("all");
  const [openChannels, setOpenChannels] = useState<Record<string, Channel[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  // "__new__" placeholder (opened via "+ Add to <section>") resolves to the new row's key.
  const selectedKey =
    selected === "__new__" ? contacts.find((c) => c.id == null)?.key ?? "account" : selected;
  const current = contacts.find((c) => c.key === selectedKey);

  /* ── dirty tracking ── */
  const changedEdits = contacts.filter((d) => {
    if (d.id == null) return false;
    const o = originals.get(d.id);
    return o && !sameContact(o, d);
  });
  const newRows = contacts.filter((d) => d.id == null);
  const metaChanged = !sameMeta(originalMeta, meta);
  const pendingCount = changedEdits.length + newRows.filter((d) => !isBlankDraft(d)).length + (metaChanged ? 1 : 0);
  const isDirty = (d: ContactDraft) =>
    d.id == null ? !isBlankDraft(d) : !sameContact(originals.get(d.id)!, d);

  /* ── actions ── */
  const patch = (key: string, p: Partial<ContactDraft>) =>
    setContacts((cs) => cs.map((c) => (c.key === key ? { ...c, ...p } : c)));

  const addContact = () => {
    const cat: CategoryKey = tab === "all" ? current?.category ?? CATEGORIES[0].key : tab;
    const d = emptyContactDraft(cat);
    setContacts((cs) => [...cs, d]);
    setSelected(d.key);
  };

  const removeNew = (key: string) => {
    const rest = contacts.filter((c) => c.key !== key);
    setContacts(rest);
    setSelected(isAdd && rest.length ? rest[rest.length - 1].key : "account");
  };

  const create = () => {
    const uid = Number(meta.uid);
    if (!meta.uid.trim() || !Number.isSafeInteger(uid) || uid <= 0) {
      focusTop("uid");
      return setError("UID must be a positive whole number.");
    }
    if (!meta.account.trim()) {
      focusTop("account");
      return setError("Account name is required.");
    }
    const { inputs, error: newError } = collectNewContacts(newRows);
    if (newError) return setError(newError);

    setError(null);
    startTransition(async () => {
      const res = await addAccountAction({ ...draftToMeta(meta), uid, contacts: inputs });
      if (res.ok) onSaved(res.account);
      else setError(res.error);
    });
  };

  const focusTop = (name: string) =>
    window.setTimeout(() => document.querySelector<HTMLInputElement>(`.af-drawer-head input[name="${name}"]`)?.focus(), 0);

  const save = () => {
    if (!account) return create();
    if (!meta.account.trim()) {
      setSelected("account");
      return setError("Account name is required.");
    }
    const bad = changedEdits.find((d) => !hasIdentity(d));
    if (bad) {
      setSelected(bad.key);
      return setError(`${bad.code || "This contact"}: keep at least a name, email or phone (or mark it Left the Org.).`);
    }
    const { inputs, error: newError } = collectNewContacts(newRows);
    if (newError) return setError(newError);
    if (pendingCount === 0) return onClose();

    setError(null);
    startTransition(async () => {
      const res = await saveAccountEditsAction(account.uid, {
        meta: metaChanged ? draftToMeta(meta) : null,
        edits: changedEdits.map(draftToEdit),
        added: inputs,
      });
      if (res.ok) onSaved(res.account);
      else setError(res.error);
    });
  };

  /* ── keyboard: Esc closes (asks if dirty), N adds a contact when not typing ── */
  useEffect(() => {
    closeRef.current = () => {
      if (pendingCount > 0 && !window.confirm("Discard unsaved changes?")) return;
      onClose();
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      const el = e.target as HTMLElement;
      const typing = el.closest("input, textarea, select, [contenteditable=true]");
      if (!typing && (e.key === "n" || e.key === "N") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>(".af-drawer-add")?.click();
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  // When the selection changes: focus the first field and keep the list item visible.
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input:not([readonly]), select")?.focus();
    listRef.current?.querySelector<HTMLElement>(".af-poc-item.is-on")?.scrollIntoView({ block: "nearest" });
  }, [selectedKey]);
  // Add mode opens with the cursor in UID (runs after the effect above).
  useEffect(() => {
    if (isAdd) document.querySelector<HTMLInputElement>('.af-drawer-head input[name="uid"]')?.focus();
  }, [isAdd]);

  /* ── list grouping ── */
  const countFor = (k: CategoryKey) => contacts.filter((c) => c.category === k).length;
  const groups = CATEGORIES.filter((c) => tab === "all" || c.key === tab)
    .map((cat) => ({ cat, items: contacts.filter((c) => c.category === cat.key) }))
    .filter((g) => g.items.length > 0 || tab !== "all");

  const linkChip = (label: string, href: string, field: keyof AccountDraft) =>
    href ? (
      <a className="af-dchip af-dchip-link" href={/^https?:/i.test(href) ? href : `https://${href}`} target="_blank" rel="noopener noreferrer">
        {label} ↗
      </a>
    ) : (
      <button
        type="button"
        className="af-dchip af-dchip-link"
        onClick={() => {
          if (isAdd) {
            setShowDetails(true);
            window.setTimeout(() => document.querySelector<HTMLInputElement>(`.af-add-details input[name="${field}"]`)?.focus(), 0);
            return;
          }
          setSelected("account");
          window.setTimeout(() => formRef.current?.querySelector<HTMLInputElement>(`input[name="${field}"]`)?.focus(), 0);
        }}
      >
        + {label}
      </button>
    );

  const fundedText = meta.funded === "true" ? "Yes" : meta.funded === "false" ? "No" : "—";

  return (
    <div className="af-drawer-backdrop" onMouseDown={() => closeRef.current()}>
      <aside
        className={`af-drawer${isAdd ? " is-add" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="af-drawer-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* ───── Header ───── */}
        {isAdd ? (
          <AddHeader
            meta={meta}
            setMeta={(p) => setMeta((m) => ({ ...m, ...p }))}
            showDetails={showDetails}
            onToggleDetails={() => setShowDetails((v) => !v)}
            fundedText={fundedText}
            linkChip={linkChip}
            datalists={datalists}
            onClose={() => closeRef.current()}
          />
        ) : (
        <header className="af-drawer-head">
          <div className="af-drawer-title-row">
            <h2 id="af-drawer-title">Edit account &amp; POCs</h2>
            <span className="af-uid-chip">UID #{account?.uid}</span>
            <span className="af-drawer-account" title={meta.account}>
              {meta.account || "Untitled account"}
            </span>
            <button type="button" className="af-drawer-close" aria-label="Close" onClick={() => closeRef.current()}>
              ×
            </button>
          </div>
          <div className="af-drawer-chips">
            <button type="button" className="af-dchip" onClick={() => setSelected("account")}>
              Funded <span>{fundedText}</span>
            </button>
            <button type="button" className="af-dchip" onClick={() => setSelected("account")}>
              Status <span>{meta.companyStatus || "—"}</span>
            </button>
            {linkChip("Contract link", meta.contractLink, "contractLink")}
            {linkChip("Company profile", meta.profileLink, "profileLink")}
            {linkChip("Platform link", meta.platformLink, "platformLink")}
            <button
              type="button"
              className={`af-dchip-action${selectedKey === "account" ? " is-on" : ""}`}
              onClick={() => setSelected("account")}
            >
              Edit account details
            </button>
          </div>
        </header>
        )}

        <div className="af-drawer-body">
          {/* ───── Left: contact list ───── */}
          <div className="af-drawer-list">
            <div className="af-tabs" role="tablist">
              <TabBtn on={tab === "all"} onClick={() => setTab("all")} label="All" count={contacts.length} />
              {CATEGORIES.map((c) => (
                <TabBtn key={c.key} on={tab === c.key} onClick={() => setTab(c.key)} label={TAB_LABEL[c.key]} count={countFor(c.key)} />
              ))}
            </div>
            <div className="af-poc-scroll" ref={listRef}>
              {groups.map(({ cat, items }) => (
                <div key={cat.key} className="af-poc-group">
                  <p className="af-poc-group-title">
                    {cat.label} <span>{items.length}</span>
                  </p>
                  {items.length === 0 && <p className="af-poc-empty">No contacts in this section.</p>}
                  {items.map((d) => {
                    const primary = d.name.trim() || d.email.trim() || d.phone.trim() || "New contact";
                    const secondary =
                      d.id == null
                        ? isAdd
                          ? cat.label
                          : "Not saved yet"
                        : d.designation.trim() || (d.source && d.source !== cat.stored ? d.source : "") || "Other";
                    return (
                      <button
                        key={d.key}
                        type="button"
                        className={`af-poc-item${d.key === selectedKey ? " is-on" : ""}`}
                        onClick={() => setSelected(d.key)}
                      >
                        <span className="af-poc-avatar">{initialsOf(d.name, d.email)}</span>
                        <span className="af-poc-text">
                          <span className="af-poc-primary">{primary}</span>
                          <span className="af-poc-secondary">{secondary}</span>
                        </span>
                        {isDirty(d) && <span className="af-poc-edited" title="Unsaved changes">•</span>}
                        <span
                          className={`af-poc-dot ${isLeft(d) ? "is-left" : "is-ok"}`}
                          title={isLeft(d) ? d.statusOrg : "Active"}
                        />
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="af-drawer-list-foot">
              <button type="button" className="af-drawer-add" onClick={addContact}>
                + Add contact
              </button>
              <kbd className="af-kbd">N</kbd>
            </div>
          </div>

          {/* ───── Right: form ───── */}
          <div className="af-drawer-form" ref={formRef}>
            {isAdd && !current ? (
              <div className="af-form-empty">
                <p>No contacts yet.</p>
                <button type="button" className="af-drawer-add" onClick={addContact}>
                  + Add contact
                </button>
              </div>
            ) : selectedKey === "account" || !current ? (
              <>
                <div className="af-form-hero">
                  <span className="af-poc-avatar af-poc-avatar-lg">{initialsOf(meta.account)}</span>
                  <span>
                    <span className="af-form-hero-name">{meta.account || "Untitled account"}</span>
                    <span className="af-form-hero-sub">Account details · UID #{account?.uid}</span>
                  </span>
                </div>
                <div className="af-modal-body af-drawer-fields">
                  <AccountFields
                    value={meta}
                    onChange={(p) => setMeta((m) => ({ ...m, ...p }))}
                    uidEditable={false}
                    datalists={datalists}
                  />
                </div>
              </>
            ) : (
              <ContactForm
                key={current.key}
                draft={current}
                original={current.id != null ? originals.get(current.id) : undefined}
                openChannels={openChannels[current.key] ?? []}
                onOpenChannel={(ch) =>
                  setOpenChannels((m) => ({ ...m, [current.key]: [...(m[current.key] ?? []), ch] }))
                }
                onChange={(p) => patch(current.key, p)}
                onRemove={current.id == null ? () => removeNew(current.key) : undefined}
                hideCodeHint={isAdd}
              />
            )}
          </div>
        </div>

        {/* ───── Footer ───── */}
        <footer className="af-drawer-foot">
          {isAdd ? (
            error ? (
              <span className="af-drawer-state is-error" role="alert">
                {error}
              </span>
            ) : (
              <span className="af-foot-spacer" />
            )
          ) : error ? (
            <span className="af-drawer-state is-error" role="alert">
              {error}
            </span>
          ) : (
            <span className={`af-drawer-state${pendingCount ? " is-dirty" : ""}`}>
              {pendingCount ? `${pendingCount} unsaved change${pendingCount === 1 ? "" : "s"}` : "All changes saved"}
            </span>
          )}
          <button type="button" className="af-btn-outline af-btn-lg" onClick={() => closeRef.current()}>
            Cancel
          </button>
          {isAdd ? (
            <button type="button" className="af-btn-dark af-btn-lg" disabled={pending} onClick={save}>
              {pending ? "Adding…" : "Add user"}
            </button>
          ) : (
            <button type="button" className="af-btn-dark af-btn-lg" disabled={pending || pendingCount === 0} onClick={save}>
              {pending ? "Saving…" : "Save changes"}
            </button>
          )}
        </footer>
      </aside>
    </div>
  );
}

function TabBtn({ on, onClick, label, count }: { on: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button type="button" role="tab" aria-selected={on} className={`af-tab${on ? " is-on" : ""}`} onClick={onClick}>
      {label} <span>{count}</span>
    </button>
  );
}

function ContactForm({
  draft: d,
  original,
  openChannels,
  onOpenChannel,
  onChange,
  onRemove,
  hideCodeHint,
}: {
  hideCodeHint?: boolean;
  draft: ContactDraft;
  original?: ContactDraft;
  openChannels: Channel[];
  onOpenChannel: (ch: Channel) => void;
  onChange: (p: Partial<ContactDraft>) => void;
  onRemove?: () => void;
}) {
  const cat = CATEGORIES.find((c) => c.key === d.category) ?? CATEGORIES[0];
  const isNew = d.id == null;
  const statuses: string[] = [...CONTACT_STATUSES];
  if (!statuses.includes(d.statusOrg)) statuses.push(d.statusOrg);

  // Source options: the category's subs; keep a legacy stored value selectable as-is.
  const stored = isNew ? "" : original?.source ?? "";
  const subOptions = cat.subs.map((s) => ({ value: isNew ? s.label : s.value, label: s.label }));
  const legacy = !isNew && stored && !cat.subs.some((s) => s.value === stored) ? stored : "";

  const shown = CHANNELS.filter((c) => d[c.key].trim() || openChannels.includes(c.key));

  const field = (k: "name" | "designation" | "email" | "phone", label: string, extra: Record<string, unknown> = {}) => (
    <label>
      {label}
      <input name={k} value={d[k]} onChange={(e) => onChange({ [k]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <>
      <div className="af-form-hero">
        <span className="af-poc-avatar af-poc-avatar-lg">{initialsOf(d.name, d.email)}</span>
        <span>
          <span className="af-form-hero-name">{d.name.trim() || d.email.trim() || "Unnamed contact"}</span>
          <span className="af-form-hero-sub">
            {cat.label}
            {d.code ? ` · ${d.code}` : isNew && !hideCodeHint ? " · code assigned on save" : ""}
          </span>
        </span>
        {onRemove && (
          <button type="button" className="af-editor-remove af-hero-remove" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>

      <div className="af-modal-body af-drawer-fields">
        <div className="af-form-grid">
          {isNew && (
            <label className="af-span-all">
              <span>
                Section <span className="af-req">*</span>
              </span>
              <select
                value={d.category}
                onChange={(e) => onChange({ category: e.target.value as CategoryKey, source: "" })}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {field("name", "Name", { maxLength: 255, placeholder: "Full name" })}
          {field("designation", "Designation", { maxLength: 255, placeholder: "e.g. Finance Controller" })}
          {field("email", "Email", { type: "email", maxLength: 255, placeholder: "name@company.com" })}
          {field("phone", "Phone", { maxLength: 255, placeholder: "+91 …" })}
          <label>
            Source (sub-section)
            {cat.subs.length ? (
              <select value={d.source} onChange={(e) => onChange({ source: e.target.value })}>
                {(isNew || !stored) && <option value="">— Select —</option>}
                {legacy && <option value={legacy}>{legacy}</option>}
                {subOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input value={d.source || "—"} readOnly className="af-readonly" />
            )}
          </label>
          <div className="af-field">
            <span className="af-field-label">Status</span>
            <div className="af-seg af-seg-lg" role="radiogroup" aria-label="Status in org">
              {statuses.map((o) => (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={d.statusOrg === o}
                  className={`af-seg-btn${d.statusOrg === o ? " is-on-plain" : ""}`}
                  onClick={() => onChange({ statusOrg: o })}
                >
                  {STATUS_LABEL[o] ?? o}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="af-field">
          <span className="af-field-label">
            Channels <span className="af-field-hint">· optional</span>
          </span>
          <div className="af-channel-chips">
            {CHANNELS.map((c) => {
              const on = shown.some((x) => x.key === c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  className={`af-channel${on ? " is-on" : ""}`}
                  onClick={() => {
                    if (!on) onOpenChannel(c.key);
                    window.setTimeout(
                      () => document.querySelector<HTMLInputElement>(`.af-drawer-form input[name="${c.key}"]`)?.focus(),
                      0,
                    );
                  }}
                >
                  {c.label}
                  {!on && " +"}
                </button>
              );
            })}
          </div>
        </div>

        {shown.length > 0 && (
          <div className="af-form-grid">
            {shown.map((c) => (
              <label key={c.key}>
                {c.label}
                <input
                  name={c.key}
                  value={d[c.key]}
                  placeholder={c.placeholder}
                  maxLength={c.key === "linkedin" ? 500 : 255}
                  onChange={(e) => onChange({ [c.key]: e.target.value })}
                />
              </label>
            ))}
          </div>
        )}
      </div>
    </>
  );
}


/* ───────────── Add mode header: title, UID + name, chips, collapsible account details ───────────── */

function AddHeader({
  meta,
  setMeta,
  showDetails,
  onToggleDetails,
  fundedText,
  linkChip,
  datalists,
  onClose,
}: {
  meta: AccountDraft;
  setMeta: (p: Partial<AccountDraft>) => void;
  showDetails: boolean;
  onToggleDetails: () => void;
  fundedText: string;
  linkChip: (label: string, href: string, field: keyof AccountDraft) => ReactNode;
  datalists: { companyStatus: string[]; customerType: string[] };
  onClose: () => void;
}) {
  const input = (k: keyof AccountDraft, props: Record<string, unknown> = {}) => (
    <input name={k} value={meta[k]} onChange={(e) => setMeta({ [k]: e.target.value })} {...props} />
  );
  const customerTypes = Array.from(new Set(["New", "Existing", ...datalists.customerType]));

  return (
    <header className="af-drawer-head af-add-head">
      <div className="af-add-title">
        <div className="af-drawer-title-row">
          <h2 id="af-drawer-title">Add User POC</h2>
          <span className="af-uid-chip af-uid-chip-soft">{meta.uid.trim() ? `#${meta.uid.trim()}` : "\u00a0"}</span>
          <button type="button" className="af-drawer-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="af-drawer-sub">Create a brand-new UID and its point-of-contact details</p>
      </div>

      <div className="af-modal-body af-drawer-fields af-add-ids">
        <div className="af-form-grid">
          <label>
            <span>
              UID <span className="af-req">*</span>
            </span>
            {input("uid", { inputMode: "numeric", placeholder: "e.g. #4310", maxLength: 12 })}
          </label>
          <label>
            <span>
              Account name <span className="af-req">*</span>
            </span>
            {input("account", { placeholder: "e.g. Acme Technologies Ltd", maxLength: 255 })}
          </label>
        </div>
      </div>

      <div className="af-drawer-chips af-add-chips">
        <button type="button" className="af-dchip" onClick={() => !showDetails && onToggleDetails()}>
          Funded <span>{fundedText}</span>
        </button>
        {linkChip("Contract link", meta.contractLink, "contractLink")}
        {linkChip("Company profile", meta.profileLink, "profileLink")}
        {linkChip("Platform link", meta.platformLink, "platformLink")}
        <button type="button" className="af-dchip-action" aria-expanded={showDetails} onClick={onToggleDetails}>
          {showDetails ? "Hide account details" : "Show account details"}
        </button>
      </div>

      {showDetails && (
        <div className="af-modal-body af-drawer-fields af-add-details">
          <div className="af-form-grid af-form-grid-3">
            <label>
              Funded(Y/N)
              <select
                name="funded"
                value={meta.funded}
                onChange={(e) => setMeta({ funded: e.target.value as AccountDraft["funded"] })}
              >
                <option value="">— Select —</option>
                <option value="true">Yes</option>
                <option value="false">No</option>
              </select>
            </label>
            <label>
              Company status
              {input("companyStatus", {
                list: "dl-add-company-status",
                placeholder: "— Select or type —",
                maxLength: 100,
                className: "af-combo",
              })}
            </label>
            <label>
              Customer New/Existing
              <select name="customerType" value={meta.customerType} onChange={(e) => setMeta({ customerType: e.target.value })}>
                <option value="">— Select —</option>
                {customerTypes.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Domain
              {input("domain", { placeholder: "e.g. tracxn.com", maxLength: 255 })}
            </label>
            <label>
              Contract link
              {input("contractLink", { type: "url", placeholder: "https://…", maxLength: 500 })}
            </label>
            <label>
              Company profile page
              {input("profileLink", { type: "url", placeholder: "https://…", maxLength: 500 })}
            </label>
            <label>
              Platform link
              {input("platformLink", { type: "url", placeholder: "https://…", maxLength: 500 })}
            </label>
          </div>
          <datalist id="dl-add-company-status">
            {datalists.companyStatus.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </div>
      )}
    </header>
  );
}
