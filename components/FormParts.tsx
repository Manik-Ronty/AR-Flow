"use client";

import { forwardRef } from "react";
import { CATEGORIES, CONTACT_STATUSES, type CategoryKey } from "@/lib/categories";
import { CONTACT_TEXT_FIELDS, type AccountDraft, type ContactDraft } from "./directory-utils";

/* ───────────── Account fields ───────────── */

export function AccountFields({
  value,
  onChange,
  uidEditable,
  datalists,
}: {
  value: AccountDraft;
  onChange: (patch: Partial<AccountDraft>) => void;
  uidEditable: boolean;
  datalists: { companyStatus: string[]; customerType: string[] };
}) {
  const text = (k: keyof AccountDraft, label: string, props: Record<string, unknown> = {}) => (
    <label>
      {label}
      <input name={k} value={value[k]} onChange={(e) => onChange({ [k]: e.target.value })} {...props} />
    </label>
  );

  return (
    <div className="af-form-grid af-form-grid-3">
      {uidEditable ? (
        text("uid", "UID *", { type: "number", min: 1, step: 1, required: true })
      ) : (
        <label>
          UID
          <input value={value.uid} readOnly className="af-readonly" />
        </label>
      )}
      {text("account", "Account name *", { required: true, maxLength: 255 })}
      {text("domain", "Domain", { placeholder: "example.com", maxLength: 255 })}
      {text("companyStatus", "Company status", { list: "dl-company-status", maxLength: 100 })}
      {text("customerType", "Customer New / Existing", { list: "dl-customer-type", maxLength: 100 })}
      <label>
        Funding status
        <select value={value.funded} onChange={(e) => onChange({ funded: e.target.value as AccountDraft["funded"] })}>
          <option value="">Unknown</option>
          <option value="true">Funded</option>
          <option value="false">Unfunded</option>
        </select>
      </label>
      {text("contractLink", "Contract link", { type: "url", maxLength: 500 })}
      {text("profileLink", "Company profile page", { type: "url", maxLength: 500 })}
      {text("platformLink", "Platform link", { type: "url", maxLength: 500 })}
      <datalist id="dl-company-status">
        {datalists.companyStatus.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="dl-customer-type">
        {datalists.customerType.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
    </div>
  );
}

/* ───────────── Status toggle ───────────── */

const STATUS_LABEL: Record<string, string> = {
  Active: "Active",
  "Left the Org.": "Left the org",
  "Incorrect Contact": "Incorrect",
};

export function StatusToggle({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const options: string[] = [...CONTACT_STATUSES];
  if (!options.includes(value)) options.push(value); // legacy value, keep selectable
  return (
    <div className="af-seg" role="radiogroup" aria-label="Status in org">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          className={`af-seg-btn${value === o ? (o === "Active" ? " is-on-ok" : " is-on-bad") : ""}`}
          onClick={() => onChange(o)}
        >
          {STATUS_LABEL[o] ?? o}
        </button>
      ))}
    </div>
  );
}

/* ───────────── One contact row editor ───────────── */

export const ContactEditor = forwardRef<
  HTMLDivElement,
  {
    draft: ContactDraft;
    onChange: (patch: Partial<ContactDraft>) => void;
    onRemove?: () => void;
    highlight?: boolean;
  }
>(function ContactEditor({ draft, onChange, onRemove, highlight }, ref) {
  const isNew = draft.id == null;
  const cat = CATEGORIES.find((c) => c.key === draft.category) ?? CATEGORIES[0];

  return (
    <div
      ref={ref}
      className={`af-editor${highlight ? " is-focus" : ""}${isNew ? " is-new" : ""}`}
      data-contact-key={draft.key}
    >
      <div className="af-editor-head">
        <span className="af-editor-code">{isNew ? "NEW" : draft.code || `#${draft.id}`}</span>
        {isNew ? (
          <>
            <select
              aria-label="Section"
              value={draft.category}
              onChange={(e) => onChange({ category: e.target.value as CategoryKey, source: "" })}
            >
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
            {cat.subs.length > 0 && (
              <select aria-label="Source" value={draft.source} onChange={(e) => onChange({ source: e.target.value })}>
                <option value="">Source —</option>
                {cat.subs.map((s) => (
                  <option key={s.label} value={s.label}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
          </>
        ) : (
          <span className="af-editor-source" title={draft.source}>
            {draft.source || "—"}
          </span>
        )}
        <span className="af-editor-spacer" />
        <StatusToggle value={draft.statusOrg} onChange={(v) => onChange({ statusOrg: v })} />
        {onRemove && (
          <button type="button" className="af-editor-remove" onClick={onRemove} aria-label="Remove new contact">
            Remove
          </button>
        )}
      </div>
      <div className="af-form-grid af-form-grid-4">
        {CONTACT_TEXT_FIELDS.map(([k, label]) => (
          <label key={k}>
            {label}
            <input
              data-field={k}
              type={k === "email" ? "email" : "text"}
              maxLength={k === "linkedin" ? 500 : 255}
              value={draft[k]}
              onChange={(e) => onChange({ [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
    </div>
  );
});
