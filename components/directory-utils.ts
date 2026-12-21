import { CATEGORIES, isActiveStatus, type CategoryKey, type Tone } from "@/lib/categories";
import type { Account, AccountMeta, Contact, ContactEdit, ContactInput } from "@/lib/directory";

/* ───────────── Display helpers ───────────── */

export type AccountTag = { text: string; tone: Tone };

/** Tone for a Company_Status value. */
export function statusTone(status: string): Tone {
  const s = status.trim().toLowerCase();
  if (["vc", "funded", "public", "yes", "y"].includes(s)) return "yes";
  if (s.startsWith("acqui")) return "acq";
  if (["deadpooled", "unfunded", "no", "n"].includes(s)) return "no";
  if (s === "pe" || s.startsWith("investment")) return "vc";
  if (s.startsWith("incubator")) return "public";
  return "blue"; // Seed, Series X, …
}

/**
 * pocAccountTag_: Company_Status if present (tone by status), else funding_status
 * true -> "Funded"/yes, false -> "Unfunded"/no, else no tag.
 */
export function accountTag(a: Pick<Account, "companyStatus" | "funded">): AccountTag | null {
  if (a.companyStatus) return { text: a.companyStatus, tone: statusTone(a.companyStatus) };
  if (a.funded === true) return { text: "Funded", tone: "yes" };
  if (a.funded === false) return { text: "Unfunded", tone: "no" };
  return null;
}

export const isLeft = (c: Pick<Contact, "statusOrg">) => !isActiveStatus(c.statusOrg);
export const codeNum = (code?: string) => Number(/\d+$/.exec(code ?? "")?.[0] ?? Number.MAX_SAFE_INTEGER);
export const asHref = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const categoryOrder = (key: CategoryKey) => CATEGORIES.findIndex((c) => c.key === key);

export async function copyText(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

/* ───────────── Form drafts ───────────── */

export type AccountDraft = {
  uid: string;
  account: string;
  domain: string;
  companyStatus: string;
  customerType: string;
  funded: "" | "true" | "false";
  contractLink: string;
  profileLink: string;
  platformLink: string;
};

export type ContactDraft = {
  key: string;
  id?: number;
  code?: string;
  category: CategoryKey;
  /** Sub label for new contacts; stored text (read-only) for existing ones. */
  source: string;
  name: string;
  designation: string;
  email: string;
  phone: string;
  linkedin: string;
  telegram: string;
  twitter: string;
  /** "Active" for blank/active rows; otherwise the stored value. */
  statusOrg: string;
};

export const CONTACT_TEXT_FIELDS = [
  ["name", "Name"],
  ["designation", "Designation"],
  ["email", "Email"],
  ["phone", "Phone"],
  ["linkedin", "LinkedIn URL"],
  ["telegram", "Telegram"],
  ["twitter", "Twitter"],
] as const;

let seq = 0;
export const newKey = () => `new-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export const emptyAccountDraft = (): AccountDraft => ({
  uid: "",
  account: "",
  domain: "",
  companyStatus: "",
  customerType: "",
  funded: "",
  contractLink: "",
  profileLink: "",
  platformLink: "",
});

export const accountToDraft = (a: Account): AccountDraft => ({
  uid: String(a.uid),
  account: a.account,
  domain: a.domain,
  companyStatus: a.companyStatus,
  customerType: a.customerType,
  funded: a.funded == null ? "" : a.funded ? "true" : "false",
  contractLink: a.contractLink,
  profileLink: a.profileLink,
  platformLink: a.platformLink,
});

export const draftToMeta = (d: AccountDraft): AccountMeta => ({
  account: d.account.trim(),
  domain: d.domain.trim(),
  companyStatus: d.companyStatus.trim(),
  customerType: d.customerType.trim(),
  funded: d.funded === "" ? null : d.funded === "true",
  contractLink: d.contractLink.trim(),
  profileLink: d.profileLink.trim(),
  platformLink: d.platformLink.trim(),
});

export const sameMeta = (a: AccountDraft, b: AccountDraft) =>
  (Object.keys(a) as (keyof AccountDraft)[]).every((k) => a[k].trim() === b[k].trim());

export const emptyContactDraft = (category: CategoryKey): ContactDraft => ({
  key: newKey(),
  category,
  source: "",
  name: "",
  designation: "",
  email: "",
  phone: "",
  linkedin: "",
  telegram: "",
  twitter: "",
  statusOrg: "Active",
});

export const contactToDraft = (c: Contact): ContactDraft => ({
  key: `c-${c.id}`,
  id: c.id,
  code: c.code,
  category: c.category,
  source: c.source,
  name: c.name,
  designation: c.designation,
  email: c.email,
  phone: c.phone,
  linkedin: c.linkedin,
  telegram: c.telegram,
  twitter: c.twitter,
  statusOrg: isActiveStatus(c.statusOrg) ? "Active" : c.statusOrg,
});

const t = (v: string) => v.trim();

export const isBlankDraft = (d: ContactDraft) =>
  CONTACT_TEXT_FIELDS.every(([k]) => !t(d[k]));

export const hasIdentity = (d: ContactDraft) => !!(t(d.name) || t(d.email) || t(d.phone));

export const sameContact = (a: ContactDraft, b: ContactDraft) =>
  CONTACT_TEXT_FIELDS.every(([k]) => t(a[k]) === t(b[k])) && a.statusOrg === b.statusOrg && a.source === b.source;

export const draftToEdit = (d: ContactDraft): ContactEdit => ({
  id: d.id!,
  name: t(d.name),
  designation: t(d.designation),
  email: t(d.email),
  phone: t(d.phone),
  linkedin: t(d.linkedin),
  telegram: t(d.telegram),
  twitter: t(d.twitter),
  statusOrg: d.statusOrg,
  source: d.source,
});

/** Initials for an avatar: from the name, else the email's local part. */
export function initialsOf(name: string, email = ""): string {
  const base = name.trim() || email.split("@")[0] || "?";
  return base
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export const draftToInput = (d: ContactDraft): ContactInput => ({
  category: d.category,
  source: d.source || undefined,
  name: t(d.name),
  designation: t(d.designation),
  email: t(d.email),
  phone: t(d.phone),
  linkedin: t(d.linkedin),
  telegram: t(d.telegram),
  twitter: t(d.twitter),
  statusOrg: d.statusOrg,
});

/** Check new contact rows: blank rows are dropped, partial rows need a name/email/phone. */
export function collectNewContacts(drafts: ContactDraft[]): { inputs: ContactInput[]; error?: string } {
  const inputs: ContactInput[] = [];
  for (const [i, d] of drafts.entries()) {
    if (isBlankDraft(d)) continue;
    if (!hasIdentity(d)) return { inputs, error: `New contact ${i + 1}: give at least a name, email or phone.` };
    inputs.push(draftToInput(d));
  }
  return { inputs };
}
