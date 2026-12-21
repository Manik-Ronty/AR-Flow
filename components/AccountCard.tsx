"use client";

import { forwardRef, type CSSProperties } from "react";
import type { Account } from "@/lib/directory";
import { PersonIcon } from "./icons";
import { accountTag, plural } from "./directory-utils";

const AccountCard = forwardRef<
  HTMLLIElement,
  { account: Account; active: boolean; focusable: boolean; onSelect: (uid: number) => void }
>(function AccountCard({ account: a, active, focusable, onSelect }, ref) {
  const tag = accountTag(a);
  return (
    <li
      ref={ref}
      role="option"
      data-uid={a.uid}
      aria-selected={active}
      tabIndex={focusable ? 0 : -1}
      className={`af-card${active ? " is-active" : ""}`}
      style={{ "--tone": tag ? `var(--af-tone-${tag.tone})` : "transparent" } as CSSProperties}
      onClick={() => onSelect(a.uid)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(a.uid);
        }
      }}
    >
      <span className="af-card-top">
        <span className="af-card-name" title={a.account}>
          {a.account || "Untitled account"}
        </span>
        {tag && <span className={`af-tag af-tone-${tag.tone}`}>{tag.text}</span>}
      </span>
      <span className="af-card-sub">
        <span className="af-card-uid">#{a.uid}</span>
        <span aria-hidden="true">·</span>
        <PersonIcon size={11} />
        <span>{plural(a.contacts.length, "contact", "contacts")}</span>
      </span>
    </li>
  );
});

export default AccountCard;
