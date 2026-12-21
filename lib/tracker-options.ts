// Shared by the server (validation) and the client (dropdowns, badges). Pure module.

/** Followup_console.Reply_Status */
export const REPLY_STATUSES = ["Follow up", "Replied", "Hold", "Email-Bounced"] as const;

/** Followup_console.Final_Status. Blank (NULL) means not finalized: the invoice is still pending. */
export const FINAL_STATUSES = [
  "Paid - Full Payment",
  "Paid - Pro-rata",
  "Paid - Retention",
  "Cancelled - Dispute",
  "Cancelled - Unresponsive",
  "TBD with PC",
] as const;

export const TBD_WITH_PC = "TBD with PC";

/** Final statuses that move an invoice to the Actioned tab. lib/counts.ts has the same rule in SQL. */
export const isActionedStatus = (finalStatus: string) => /^(paid|cancel)/i.test(finalStatus.trim());

/** Any final status (blank, "Pending" and "Follow-up" are not final) locks mails and follow-ups until it is set back to blank. */
export const isFinalized = (finalStatus: string) => !/^(pending|follow\s*-?\s*up)?$/i.test(finalStatus.trim());

export const REGIONS = ["India", "APAC", "EMEA", "Americas"] as const;

export const MAX_INTERVAL_DAYS = 30;

/** Automatic Collection_comments rows have User_Name "System" or "System · <who did it>". */
export const SYSTEM_USER = "System";
export const isSystemUser = (userName: string) => userName === SYSTEM_USER || userName.startsWith(`${SYSTEM_USER} · `);

/** Prefix of the comment saved with a snooze. */
export const SNOOZE_PREFIX = "Snoozed: ";

/* ───────────── POC contacts ───────────── */

/** POC_Comments.Contact_Type, in the order used to break ties on the same due date. */
export const CONTACT_TYPES = ["Email", "Phone", "LinkedIn", "Telegram", "Twitter"] as const;

/** Sections of the invoice page, by first letter of Poc_code. L = website contact. */
export const POC_SECTIONS = [
  { title: "Billing POC details", prefixes: "B" },
  { title: "Alternate POC details", prefixes: "AL" },
  { title: "CXO details", prefixes: "C" },
] as const;

const SOCIAL = ["A1 - Not Available", "A2 - No Response", "A3 - Blocked", "B1 - Message sent"];

/** POC_Comments.Status choices per contact type (spelling kept as in the existing data). */
export const POC_STATUSES: Record<string, readonly string[]> = {
  email: [
    "A1 - Not Available",
    "A2 - No Response",
    "A3 - Bounced",
    "B1 - Response Awaited",
    "B2 - Reminder Sent, response awaited",
    "B3 - Response Received",
    "B4 - Extension Requested",
    "B5 - Query Raised",
    "B6 - Disputed",
  ],
  phone: [
    "A1 - Not Available",
    "A2 - No Response",
    "A3 - Not valid",
    "A4 - Responded once then no response",
    "A5 - Whatsapp message not delivered",
    "A6 - Message read but no response",
    "A7 - Blocked",
    "B1 - Not reachable",
    "B2 - Switched off",
    "B3 - Busy",
    "B4 - Responded",
    "B5 - Message sent",
    "B6 - Whatsapp message sent",
    "B7 - Message not read",
    "B8 - Querry raised over call",
    "B9 - Dispute raised over call",
  ],
  linkedin: ["B4 - Responded"],
  telegram: SOCIAL,
  twitter: SOCIAL,
};
