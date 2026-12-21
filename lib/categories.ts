// Shared by the server (read/write logic) and the client (section order, tones, forms).
// Single source of truth for POC categories: order = section order.

export type Tone = "vc" | "public" | "yes" | "no" | "acq" | "blue";
export type CategoryKey = "billing" | "alternate" | "cxo" | "website";

export type SubSource = {
  /** Short label shown in the UI. */
  label: string;
  /** Exact string stored in Contact_Details.Source_Poc (matches existing rows). */
  value: string;
};

export type Category = {
  key: CategoryKey;
  /** Section heading in the UI. */
  label: string;
  /** Exact string written to Contact_Details.POC_category (matches existing rows). */
  stored: string;
  /** poc_code prefix: B1, A2, C3, L1 … */
  prefix: string;
  tone: Tone;
  subs: SubSource[];
};

const CS: SubSource = { label: "CS", value: "CS - (CS and BD Sources)" };
const BD: SubSource = { label: "BD", value: "BD - (CS and BD Sources)" };

export const CATEGORIES: readonly Category[] = [
  {
    key: "billing",
    label: "Billing POC details",
    stored: "Billing POC details",
    prefix: "B",
    tone: "yes",
    subs: [CS, BD],
  },
  {
    key: "alternate",
    label: "Alternate POC details",
    stored: "Alternate POC details from",
    prefix: "A",
    tone: "blue",
    subs: [
      CS,
      BD,
      { label: "Platform Subscriber", value: "Platform Subscriber Details" },
      { label: "Historical billing PoC", value: "Historical billing PoC" },
      { label: "MCA website", value: "Details from MCA website" },
    ],
  },
  {
    key: "cxo",
    label: "CXO details",
    stored: "CXO details from",
    prefix: "C",
    tone: "vc",
    subs: [
      { label: "Tracxn platform", value: "Data from Tracxn platform" },
      { label: "LinkedIn/Website", value: "LinkedIn/Website" },
    ],
  },
  {
    key: "website",
    label: "Website contact details",
    stored: "Website: contact email & boardline number",
    prefix: "L",
    tone: "public",
    subs: [],
  },
];

const firstWord = (s: string) =>
  s.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";

/**
 * Resolve a stored POC_category (or a category key) to a Category by its FIRST WORD,
 * case-insensitive. "Alternate POC details" and "Alternate POC details from" both match
 * Alternate; "Website: contact …" matches Website. Falls back to CATEGORIES[0].
 */
export function matchCategory(raw: string | null | undefined): Category {
  const w = firstWord(raw ?? "");
  return CATEGORIES.find((c) => c.key === w || firstWord(c.stored) === w) ?? CATEGORIES[0];
}

/** Map a stored Source_Poc value back to its short label, if it is one of the known subs. */
export function sourceLabel(category: Category, stored: string): string {
  return category.subs.find((s) => s.value === stored)?.label ?? stored;
}

/* ───────────── Contact status (Status_in_Org) ───────────── */

/** Values the UI writes. Blank (legacy rows) is shown as Active. */
export const CONTACT_STATUSES = ["Active", "Left the Org.", "Incorrect Contact"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

/** "Active" or blank -> active; any other non-empty value -> left the org. */
export function isActiveStatus(statusOrg: string): boolean {
  const s = statusOrg.trim().toLowerCase();
  return s === "" || s === "active";
}
