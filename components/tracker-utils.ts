import type { TrackerRow } from "@/lib/email-tracker";

/* Everything is shown in Indian time, whatever the browser's own time zone is. */
const IST_OFFSET_MS = 5.5 * 3_600_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

/** Instant -> "2026-11-15", the calendar day in India */
export const istDay = (time: number) => new Date(time + IST_OFFSET_MS).toISOString().slice(0, 10);

/** "2026-11-15" -> "15-Nov-26" */
export function formatDate(date: string | null): string {
  if (!date) return "—";
  const [y, m, d] = date.split("-");
  return `${d}-${MONTHS[Number(m) - 1]}-${y.slice(2)}`;
}

/** ISO instant -> "15-Nov-26" (IST) */
export const formatDay = (isoTime: string | null) => (isoTime ? formatDate(istDay(Date.parse(isoTime))) : "—");

/** ISO instant -> "15-Nov-26, 03:05 PM" (IST), or "Today, 03:05 PM" when now is given */
export function formatDateTime(isoTime: string | null, now?: number): string {
  if (!isoTime) return "—";
  const time = Date.parse(isoTime);
  const t = new Date(time + IST_OFFSET_MS);
  const h = t.getUTCHours();
  const day = now !== undefined && istDay(now) === istDay(time) ? "Today" : formatDay(isoTime);
  return `${day}, ${pad(h % 12 || 12)}:${pad(t.getUTCMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

const SYMBOLS: Record<string, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  AUD: "A$",
  CAD: "C$",
  SGD: "S$",
  CHF: "CHF ",
};

/** Split so the symbol and the decimals can be drawn lighter than the main figure. */
export function amountParts(currency: string, amount: number): { symbol: string; whole: string; decimals: string } {
  const code = currency.toUpperCase();
  const [whole, decimals] = amount
    .toLocaleString(code === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split(".");
  return { symbol: SYMBOLS[code] ?? (code ? `${code} ` : ""), whole, decimals };
}

export function formatAmount(currency: string, amount: number | null): string {
  if (amount == null) return "—";
  const p = amountParts(currency, amount);
  return `${p.symbol}${p.whole}.${p.decimals}`;
}

/** "ankit.raj@company.com" or "ankit.raj" -> "Ankit Raj"; full names stay as they are */
export function personName(userName: string): string {
  if (!userName || userName.includes(" ")) return userName || "Unknown";
  return userName
    .split("@")[0]
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/* ───────────────────────── Mail state ───────────────────────── */

/**
 * unsent    – nothing sent or queued yet
 * scheduled – the first mail is queued for the mail engine
 * running   – follow-ups are on
 * idle      – first mail sent, follow-ups off
 */
export type MailState = "unsent" | "scheduled" | "running" | "idle";

export function mailState(r: TrackerRow): MailState {
  const sent = r.mailSentTimestamp != null || r.firstMailSentTimestamp != null || r.rfcId !== "";
  if (!sent && r.sendMail) return "scheduled";
  if (r.startFollowUp && !r.stopFollowUp) return "running";
  return sent ? "idle" : "unsent";
}

/* ───────────────────────── Colours ───────────────────────── */

export type BadgeTone = "good" | "warn" | "bad" | "neutral";

export function invoiceStatusTone(status: string): BadgeTone {
  const s = status.toLowerCase();
  if (/dispute|cancel|unresponsive|overdue/.test(s)) return "bad";
  if (s.includes("query")) return "warn";
  return "neutral";
}

export function finalStatusTone(status: string): "" | "is-paid" | "is-cancel" | "is-tbd" {
  const s = status.toLowerCase();
  if (s.includes("paid")) return "is-paid";
  if (s.includes("cancel")) return "is-cancel";
  if (s.includes("tbd with pc")) return "is-tbd";
  return "";
}

export function pocStatusTone(status: string): "empty" | "good" | "warn" | "bad" | "" {
  const s = status.toLowerCase();
  if (!s) return "empty";
  if (/response received|message sent/.test(s) || (s.includes("responded") && !s.includes("no response"))) return "good";
  if (/awaited|reminder|extension/.test(s)) return "warn";
  if (/bounced|blocked|not valid|disputed/.test(s)) return "bad";
  return "";
}

/** Colour of an automatic Activity line */
export function activityTone(text: string): string {
  const s = text.toLowerCase();
  if (s.startsWith("final status")) return finalStatusTone(s);
  if (s.includes("follow-up started") || s.startsWith("mail scheduled") || s.includes("mail sent")) return "is-mail";
  if (s.includes("follow-up paused") || s.includes("follow-up stopped")) return "is-pause";
  if (s.includes("snooze")) return "is-snooze";
  return "";
}
