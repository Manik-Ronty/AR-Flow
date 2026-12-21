// When mails go out. Pure module; every calendar rule uses Indian time.

const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;
/** A Date whose UTC fields read as the Indian wall clock. */
const wall = (d: Date) => new Date(d.getTime() + IST);

/** Follow-up number (1 = first follow-up) -> template code. */
export function pickFollowUpTemplate(n: number): string {
  if (n <= 4) return "FOLLOWUP_TEMP_1";
  if (n <= 6) return "FOLLOWUP_TEMP_2";
  if (n <= 10) return "FOLLOWUP_TEMP_3";
  return "FOLLOWUP_TEMP_4";
}

/** Automations pause for a human after every 10th follow-up. */
export const isInterruptCount = (n: number) => n > 0 && n % 10 === 0;
/** After these follow-ups the mail moves to the next contact. */
export const isEscalationCount = (n: number) => n === 4 || n === 6;

/** Business days between mails when nobody typed an interval: closer at first, wider later. */
export function autoInterval(daysSinceFirstSend: number): number {
  if (daysSinceFirstSend <= 30) return 3;
  if (daysSinceFirstSend <= 60) return 5;
  return 7;
}

const isWeekend = (w: Date) => w.getUTCDay() === 0 || w.getUTCDay() === 6;

export function addBusinessDays(from: Date, days: number): Date {
  const w = wall(from);
  for (let left = days; left > 0; ) {
    w.setUTCDate(w.getUTCDate() + 1);
    if (!isWeekend(w)) left--;
  }
  return new Date(w.getTime() - IST);
}

/**
 * from + N business days at the same time of day. If that is still snoozed: the first weekday after the snooze.
 * Five minutes early, so a job that runs at the same time each day doesn't just miss it.
 */
export function nextBusinessDays(from: Date, intervalDays: number, snoozeTill: Date | null): Date {
  let next = addBusinessDays(from, intervalDays);
  if (snoozeTill && snoozeTill >= next) {
    const w = wall(snoozeTill);
    const time = wall(from);
    w.setUTCHours(time.getUTCHours(), time.getUTCMinutes(), time.getUTCSeconds(), 0);
    do w.setUTCDate(w.getUTCDate() + 1);
    while (isWeekend(w));
    next = new Date(w.getTime() - IST);
  }
  return new Date(next.getTime() - 5 * 60_000);
}

const WINDOWS: Record<string, { from: number; to: number; label: string }> = {
  India: { from: 9, to: 10, label: "India (9:00 AM–10:00 AM IST, Mon–Fri)" },
  APAC: { from: 9, to: 10, label: "APAC (9:00 AM–10:00 AM IST, Mon–Fri)" },
  EMEA: { from: 14, to: 15, label: "EMEA (2:00–3:00 PM IST, Mon–Fri)" },
  Americas: { from: 19, to: 21, label: "Americas (7:00–9:00 PM IST, Mon–Fri)" },
};

export function regionWindow(region: string, now: Date): { open: boolean; label: string } {
  const w = WINDOWS[region];
  if (!w) return { open: false, label: region };
  const t = wall(now);
  const hour = t.getUTCHours();
  return { open: !isWeekend(t) && hour >= w.from && hour < w.to, label: w.label };
}

export const openRegions = (now: Date) => Object.keys(WINDOWS).filter((r) => regionWindow(r, now).open);

/** Whole days since the first mail, not counting days the invoice was snoozed. */
export const activeDaysSince = (first: Date, snoozedDays: number, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - first.getTime()) / DAY) - snoozedDays);

export const isPast90Days = (first: Date, snoozedDays: number, now: Date) => activeDaysSince(first, snoozedDays, now) > 90;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Days spent snoozed, worked out from the invoice's automatic activity lines
 * ("Snoozed till 24-Dec-26", "Snooze cleared"), oldest first. There is no column for it.
 */
export function snoozedDays(events: { text: string; at: Date }[], now: Date): number {
  let total = 0;
  let start: number | null = null;
  let end = 0;
  const close = (at: number) => {
    if (start !== null) total += Math.max(0, Math.min(at, end) - start);
    start = null;
  };
  for (const e of events) {
    const m = /^Snoozed till (\d{2})-([A-Z][a-z]{2})-(\d{2})$/.exec(e.text);
    if (!m && e.text !== "Snooze cleared") continue;
    close(e.at.getTime());
    if (!m) continue;
    start = e.at.getTime();
    end = Date.UTC(2000 + Number(m[3]), MONTHS.indexOf(m[2]), Number(m[1]) + 1) - IST;
  }
  close(now.getTime());
  return Math.round(total / DAY);
}
