import "server-only";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { isActiveStatus } from "../categories";
import { db } from "../db";
import { CONTACT_TYPES, POC_SECTIONS, SYSTEM_USER, isFinalized } from "../tracker-options";
import { TrackerError, actorName, s, systemComment, type Actor } from "../tracker-db";
import {
  addressesIn,
  buildCc,
  buildSubject,
  cleanBody,
  escapeHtml,
  htmlToText,
  isInternal,
  placeholdersFor,
  renderTemplate,
  unfilledPlaceholders,
} from "./compose";
import { assertMailReady, findThread, getThread, mailConfig, searchThreads, sendMail, type GmailMessage } from "./gmail";
import {
  activeDaysSince,
  addBusinessDays,
  autoInterval,
  isEscalationCount,
  isInterruptCount,
  isPast90Days,
  nextBusinessDays,
  openRegions,
  pickFollowUpTemplate,
  regionWindow,
  snoozedDays,
} from "./schedule";

export const REPLY = {
  followUp: "Follow up",
  replied: "Replied",
  bounced: "Email-Bounced",
  autoStopped: "Auto stopped",
  tenDone: "10 Follow-ups Done",
  linkMissing: "Payment Link Missing",
  cxo: "Escalated to CXO",
} as const;

/* ───────────────────────── The row ───────────────────────── */

export type MailRow = {
  id: number;
  invoiceNumber: string;
  invoiceDate: string | null;
  dueDays: number | null;
  uid: number | null;
  accountName: string;
  currency: string;
  amount: number | null;
  region: string;
  email: string;
  cc: string;
  sendMail: boolean;
  mailTemplate: string;
  rfcId: string;
  running: boolean;
  interval: number | null;
  nextMail: Date | null;
  followUps: number;
  mailSent: Date | null;
  firstMailSent: Date | null;
  replyStatus: string;
  finalStatus: string;
  snoozeTill: Date | null;
  followUpTemplate: string;
  paymentLink: boolean;
  initialBody: string;
  followUpBody: string;
  recipientName: string;
};

const date = (v: unknown) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null);

export async function readMailRow(conn: Pick<PoolConnection, "query">, id: number): Promise<MailRow> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT *, DATE_FORMAT(Invoice_Date, '%Y-%m-%d') AS invoice_day, DATEDIFF(CURDATE(), Due_Date) AS due_days
       FROM Followup_console WHERE id = ?`,
    [id],
  );
  const r = rows[0];
  if (!r) throw new TrackerError("This invoice was not found. Reload the page.");
  return {
    id: Number(r.id),
    invoiceNumber: s(r.Invoice_Number),
    invoiceDate: r.invoice_day ?? null,
    dueDays: r.due_days == null ? null : Number(r.due_days),
    uid: r.UID == null ? null : Number(r.UID),
    accountName: s(r.Account_Name),
    currency: s(r.Currency),
    amount: r.Amount == null ? null : Number(r.Amount),
    region: s(r.Region),
    email: s(r.Email),
    cc: s(r.Cc),
    sendMail: Boolean(r.Send_Mail),
    mailTemplate: s(r.Mail_Template),
    rfcId: s(r.RFC_ID),
    running: Boolean(r.Start_Follow_Up) && !r.Stop_Follow_Up,
    interval: Number(r.Follow_Up_Interval) >= 1 ? Number(r.Follow_Up_Interval) : null,
    nextMail: date(r.Next_Mail_Timestamp),
    followUps: Number(r.No_Of_Follow_Ups ?? 0),
    mailSent: date(r.Mail_Sent_Timestamp),
    firstMailSent: date(r.First_Mail_Sent_Timestamp),
    replyStatus: s(r.Reply_Status),
    finalStatus: s(r.Final_Status),
    snoozeTill: date(r.Snooze_Till),
    followUpTemplate: s(r.Follow_Up_Template),
    paymentLink: Boolean(r.Payment_Link_Included),
    initialBody: s(r.Initial_Send_Mail_Body),
    followUpBody: s(r.Follow_Up_Mail_Body),
    recipientName: s(r.Recipient_Name),
  };
}

export const firstMailDone = (row: MailRow) => Boolean(row.rfcId || row.firstMailSent || row.mailSent);
const snoozedNow = (row: MailRow, now: Date) => row.snoozeTill !== null && row.snoozeTill >= now;

async function update(conn: PoolConnection, id: number, actor: Actor, fields: Record<string, unknown>) {
  const names = Object.keys(fields);
  await conn.query<ResultSetHeader>(
    `UPDATE Followup_console SET ${names.map((n) => `${n} = ?`).join(", ")}, User_Name = ? WHERE id = ?`,
    [...names.map((n) => fields[n]), actorName(actor), id],
  );
}

const stopFields = (replyStatus: string) => ({ Start_Follow_Up: 0, Stop_Follow_Up: 1, Reply_Status: replyStatus });

/**
 * One mail per invoice at a time, across all servers and jobs. Everything inside uses the given connection,
 * because the lock belongs to it.
 */
async function withMailLock<T>(id: number, fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await db.getConnection();
  const name = `arflow-mail-${id}`;
  let healthy = true;
  try {
    const [[lock]] = await conn.query<RowDataPacket[]>("SELECT GET_LOCK(?, 0) AS ok", [name]);
    if (Number(lock.ok) !== 1) throw new TrackerError("A mail for this invoice is being sent right now. Try again in a moment.");
    try {
      return await fn(conn);
    } finally {
      await conn.query("SELECT RELEASE_LOCK(?)", [name]).catch(() => (healthy = false));
    }
  } finally {
    // A broken connection is dropped; the database then frees its lock.
    if (healthy) conn.release();
    else conn.destroy();
  }
}

/** Records a mail that already went out. Tried again if the database hiccups, because the mail can't be taken back. */
async function record(conn: PoolConnection, write: () => Promise<void>) {
  for (let attempt = 1; ; attempt++) {
    try {
      await conn.beginTransaction();
      await write();
      await conn.commit();
      return;
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (attempt === 3) throw err;
      await new Promise((r) => setTimeout(r, attempt * 500));
    }
  }
}

/* ───────────────────────── Threads ───────────────────────── */

const isBounce = (m: GmailMessage) => /(mailer-daemon|postmaster)@/i.test(m.from);
const isCustomer = (header: string) => addressesIn(header).some((a) => !isInternal(a));
const people = (m: GmailMessage) => addressesIn([m.replyTo, m.from, m.to, m.cc, m.bcc].join(","));

/** What the customer's side did in this thread since the given time. */
export function threadOutcome(messages: GmailMessage[], since: Date): "replied" | "bounced" | null {
  const fresh = messages.filter((m) => m.date > since && !m.sendTag);
  if (fresh.some((m) => !isBounce(m) && (isCustomer(m.from) || isCustomer(m.replyTo)))) return "replied";
  return fresh.some(isBounce) ? "bounced" : null;
}

/** Last real message that includes someone outside the company. */
export function replyTarget(messages: GmailMessage[]): GmailMessage {
  const target = messages.findLast((m) => !isBounce(m) && people(m).some((a) => !isInternal(a)));
  if (!target) throw new TrackerError("Not sent: every message in this thread is a bounce or internal, so there is nobody to answer.");
  return target;
}

function quoteOf(m: GmailMessage): string {
  const when = m.date.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const inner = /<body[^>]*>([\s\S]*)<\/body>/i.exec(m.html)?.[1] ?? m.html;
  return (
    `<br><br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">On ${escapeHtml(when)}, ${escapeHtml(m.from)} wrote:<br></div>` +
    `<blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${inner}</blockquote></div>`
  );
}

/* ───────────────────────── One mail ───────────────────────── */

type Kind = "initial" | "followup";
/** Identifies one planned mail, so it can be recognised in Gmail. */
const sendTag = (row: MailRow, kind: Kind) =>
  `${encodeURIComponent(row.invoiceNumber)}#${kind === "initial" ? "first" : `followup-${row.followUps + 1}`}`;

/** The body that will be sent: the saved edit if there is one, else the filled template. */
export async function bodyFor(conn: Pick<PoolConnection, "query">, row: MailRow, kind: Kind): Promise<string> {
  const saved = kind === "initial" ? row.initialBody : row.followUpBody;
  if (saved) return saved;
  const code = kind === "initial" ? row.mailTemplate : pickFollowUpTemplate(row.followUps + 1);
  return renderTemplate(conn, code, row.paymentLink, placeholdersFor(row));
}

function assertFilled(body: string) {
  const missing = unfilledPlaceholders(body);
  if (missing.length) {
    throw new TrackerError(`Fill in ${missing.map((m) => `<${m}>`).join(", ")} in the mail preview first.`);
  }
}

type Sent = { at: Date; subject: string; rfcId: string };

async function sendTemplateMail(
  row: MailRow,
  kind: Kind,
  body: string,
  thread: GmailMessage[],
): Promise<Sent> {
  assertFilled(body);
  const subject = buildSubject(row.invoiceNumber);
  const tag = sendTag(row, kind);
  const c = mailConfig();
  const to = Array.from(new Set(addressesIn(row.email)));

  // Went out on an earlier try whose result was lost: record that mail instead of sending a second one.
  const candidates = thread.length
    ? thread
    : (
        await Promise.all(
          (await searchThreads(`in:sent newer_than:7d subject:${JSON.stringify(row.invoiceNumber)}`, 5)).map(getThread),
        )
      ).flat();
  const earlier = candidates.find((m) => m.sendTag === tag);
  if (earlier) return { at: earlier.date, subject, rfcId: row.rfcId || toRfcId(earlier.messageId) };

  // Taken before sending and in whole seconds, as stored: even an instant bounce is later than this.
  const at = new Date(Math.floor(Date.now() / 1000) * 1000);
  if (thread.length) {
    const target = replyTarget(thread);
    const own = new Set([c.from, c.mailbox.toLowerCase()]);
    await sendMail({
      to,
      // Everyone already in the conversation stays copied.
      cc: buildCc(to, addressesIn(row.cc), c.ccAlways, people(target).filter((a) => !own.has(a) && !/^(mailer-daemon|postmaster)@/.test(a))),
      subject,
      html: body + quoteOf(target),
      text: htmlToText(body),
      sendTag: tag,
      reply: { threadId: target.threadId, messageId: target.messageId, references: target.references },
    });
    return { at, subject, rfcId: row.rfcId };
  }

  const sent = await sendMail({
    to,
    cc: buildCc(to, addressesIn(row.cc), c.ccAlways),
    subject,
    html: body,
    text: htmlToText(body),
    sendTag: tag,
  });
  return { at, subject, rfcId: toRfcId(sent.messageId) };
}

const toRfcId = (messageId: string) => `rfc822msgid:${messageId.replace(/^<|>$/g, "")}`;

/* ───────────────────────── POC rows ───────────────────────── */

const CONTACT_COLUMN = { Email: "Email", Phone: "Phone", LinkedIn: "Linked_in", Telegram: "Telegram", Twitter: "Twitter" } as const;
const CODE_ORDER = POC_SECTIONS.map((x) => x.prefixes).join("");

type Contact = { code: string; name: string; email: string; row: RowDataPacket };

/** Active contacts with a code, in the order they are approached: Billing, Alternate, Website, CXO. */
async function rankedContacts(conn: PoolConnection, uid: number | null): Promise<Contact[]> {
  if (uid === null) return [];
  const [rows] = await conn.query<RowDataPacket[]>("SELECT * FROM Contact_Details WHERE UID = ? ORDER BY id", [uid]);
  const byCode = new Map<string, Contact>();
  for (const row of rows) {
    const code = s(row.poc_code);
    if (!code || !CODE_ORDER.includes(code[0].toUpperCase()) || !isActiveStatus(s(row.Status_in_Org)) || byCode.has(code)) continue;
    byCode.set(code, { code, name: s(row.Name), email: s(row.Email), row });
  }
  const rank = (code: string) => CODE_ORDER.indexOf(code[0].toUpperCase());
  return Array.from(byCode.values()).sort(
    (a, b) => rank(a.code) - rank(b.code) || a.code.localeCompare(b.code, "en", { numeric: true }),
  );
}

/**
 * After a mail: one POC_Comments row per way to reach each contact.
 * Email is due 6 business days after a mail to that address; other channels follow one contact at a time, 2 days apart.
 * After a follow-up only missing dates are filled in.
 */
async function stampPocRows(conn: PoolConnection, row: MailRow, sentAt: Date, first: boolean) {
  const sentTo = new Set(addressesIn(`${row.email},${row.cc}`));
  const values: unknown[][] = [];
  const day = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
  let step = 0;
  for (const c of await rankedContacts(conn, row.uid)) {
    const types = CONTACT_TYPES.filter((t) => s(c.row[CONTACT_COLUMN[t]]) !== "");
    const chainDue = types.some((t) => t !== "Email") ? day(addBusinessDays(sentAt, 6 + 2 * step++)) : null;
    for (const type of types) {
      if (!first && type !== "Email") continue;
      const mailed = addressesIn(c.email).some((a) => sentTo.has(a));
      const due = type !== "Email" ? chainDue : mailed ? day(addBusinessDays(sentAt, 6)) : null;
      values.push([row.invoiceNumber, row.uid, row.accountName, c.code, type, due, snoozedNow(row, sentAt) ? "Yes" : "No", SYSTEM_USER]);
    }
  }
  if (!values.length) return;
  await conn.query<ResultSetHeader>(
    `INSERT INTO POC_Comments (Invoice_no, UID, Customer_Name, Poc_code, Contact_Type, Comment_Due_on, Snooze_Status, User_Name)
     VALUES ? ON DUPLICATE KEY UPDATE Comment_Due_on = ${
       first
         ? "IF(VALUES(Contact_Type) = 'Email', COALESCE(VALUES(Comment_Due_on), Comment_Due_on), COALESCE(Comment_Due_on, VALUES(Comment_Due_on)))"
         : "COALESCE(Comment_Due_on, VALUES(Comment_Due_on))"
     }`,
    [values],
  );
}

/* ───────────────────────── First mail ───────────────────────── */

/**
 * Sends the first mail, or schedules it when the region's sending hours are closed.
 * Returns the hours it is waiting for, or null when it was sent.
 */
export async function sendFirstMail(id: number, actor: Actor): Promise<{ waitingFor: string | null }> {
  return withMailLock(id, async (conn) => {
    const row = await readMailRow(conn, id);
    const now = new Date();
    if (isFinalized(row.finalStatus)) throw new TrackerError(`Final status is "${row.finalStatus}". Set it to blank first.`);
    if (firstMailDone(row)) throw new TrackerError("The first mail was already sent. Reload the page.");
    if (!row.email) throw new TrackerError("Choose at least one recipient and save.");
    if (!row.mailTemplate.startsWith("EMAIL_TEMP_")) throw new TrackerError("Choose a mail template and save.");
    const alsoFollowUp = row.followUpTemplate !== "";

    const window = regionWindow(row.region, now);
    if (row.region && !window.open) {
      if (!row.sendMail) {
        await record(conn, async () => {
          await update(conn, id, actor, { Send_Mail: 1 });
          await systemComment(conn, id, actor, `Mail scheduled · ${window.label}`);
        });
      }
      return { waitingFor: window.label };
    }
    if (snoozedNow(row, now)) throw new TrackerError("This invoice is snoozed. Clear the snooze first.");
    if (row.nextMail && row.nextMail > now) throw new TrackerError("This mail is not due yet.");

    assertMailReady();
    const sent = await sendTemplateMail(row, "initial", await bodyFor(conn, row, "initial"), []);
    await record(conn, async () => {
      const interval = row.interval ?? autoInterval(0);
      await update(conn, id, actor, {
        Send_Mail: 1,
        Mail_Sent_Timestamp: sent.at,
        First_Mail_Sent_Timestamp: sent.at,
        Subject: sent.subject,
        RFC_ID: sent.rfcId,
        Initial_Send_Mail_Body: null,
        ...(alsoFollowUp
          ? {
              Follow_Up_Interval: interval,
              Start_Follow_Up: 1,
              Stop_Follow_Up: 0,
              Next_Mail_Timestamp: nextBusinessDays(sent.at, interval, row.snoozeTill),
              Reply_Status: REPLY.followUp,
            }
          : { Start_Follow_Up: 0, Stop_Follow_Up: 0, Next_Mail_Timestamp: null }),
      });
      await systemComment(conn, id, actor, "Initial mail sent");
      if (alsoFollowUp) await systemComment(conn, id, actor, "Follow-up started");
      await stampPocRows(conn, row, sent.at, true);
    });
    return { waitingFor: null };
  });
}

/* ───────────────────────── Follow-ups ───────────────────────── */

export async function readEvents(conn: Pick<PoolConnection, "query">, invoiceNumber: string): Promise<{ text: string; at: Date }[]> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT Comment_Text, Comment_Timestamp FROM Collection_comments
      WHERE Invoice_Number = ? AND (User_Name = 'System' OR User_Name LIKE 'System · %')
      ORDER BY Comment_Timestamp, id`,
    [invoiceNumber],
  );
  return rows.map((r) => ({ text: s(r.Comment_Text), at: r.Comment_Timestamp as Date }));
}

const lastStart = (events: { text: string; at: Date }[]) => events.findLast((e) => e.text === "Follow-up started")?.at;

/** Typed interval, else the automatic one for how long this invoice has been chased. */
export function intervalFor(row: MailRow, events: { text: string; at: Date }[], now: Date): number {
  const first = row.firstMailSent ?? row.mailSent;
  return row.interval ?? autoInterval(first ? activeDaysSince(first, snoozedDays(events, now), now) : 0);
}

function tooOld(row: MailRow, events: { text: string; at: Date }[], now: Date): boolean {
  const first = row.firstMailSent ?? row.mailSent;
  return first !== null && isPast90Days(first, snoozedDays(events, now), now);
}

/** Switches follow-ups on; the background job sends them. Runs in the caller's transaction. Returns false after 90 days. */
export async function queueFollowUp(conn: PoolConnection, id: number, actor: Actor): Promise<boolean> {
  const row = await readMailRow(conn, id);
  const now = new Date();
  if (isFinalized(row.finalStatus)) throw new TrackerError(`Final status is "${row.finalStatus}". Set it to blank first.`);
  if (!firstMailDone(row)) throw new TrackerError("Send the first mail before starting follow-up.");
  if (!row.email) throw new TrackerError("Choose at least one recipient and save.");
  const events = await readEvents(conn, row.invoiceNumber);
  if (tooOld(row, events, now)) {
    await update(conn, id, actor, stopFields(REPLY.autoStopped));
    return false;
  }
  assertFilled(await bodyFor(conn, row, "followup"));
  const interval = intervalFor(row, events, now);
  await update(conn, id, actor, {
    Follow_Up_Interval: interval,
    Start_Follow_Up: 1,
    Stop_Follow_Up: 0,
    Next_Mail_Timestamp: nextBusinessDays(row.mailSent ?? now, interval, row.snoozeTill),
    Reply_Status: REPLY.followUp,
  });
  if (!row.running) await systemComment(conn, id, actor, "Follow-up started");
  return true;
}

/** Moves a running follow-up's next mail after its snooze or interval changed. */
export async function rescheduleFollowUp(conn: PoolConnection, id: number, actor: Actor) {
  const row = await readMailRow(conn, id);
  if (!row.running) return;
  const now = new Date();
  const interval = intervalFor(row, await readEvents(conn, row.invoiceNumber), now);
  await update(conn, id, actor, { Next_Mail_Timestamp: nextBusinessDays(row.mailSent ?? now, interval, row.snoozeTill) });
}

export type FollowUpOutcome = "sent" | "not due" | "auto stopped" | "replied" | "bounced" | "payment link missing";

/** One follow-up from the background job. Everything is checked again under the lock, right before sending. */
async function sendFollowUp(id: number): Promise<FollowUpOutcome> {
  return withMailLock(id, async (conn) => {
    const row = await readMailRow(conn, id);
    const now = new Date();
    if (
      !row.running ||
      isFinalized(row.finalStatus) ||
      !firstMailDone(row) ||
      !row.nextMail ||
      row.nextMail > now ||
      snoozedNow(row, now) ||
      (row.region && !regionWindow(row.region, now).open)
    ) {
      return "not due";
    }
    if (!row.email) throw new TrackerError("No recipient is saved.");
    const events = await readEvents(conn, row.invoiceNumber);
    if (tooOld(row, events, now)) {
      await update(conn, id, null, stopFields(REPLY.autoStopped));
      return "auto stopped";
    }

    const thread = await findThread(row.rfcId);
    const outcome = await customerOutcome(row, thread, events);
    if (outcome) {
      await update(conn, id, null, stopFields(outcome === "replied" ? REPLY.replied : REPLY.bounced));
      return outcome;
    }

    const body = await bodyFor(conn, row, "followup");
    if (unfilledPlaceholders(body).some((p) => p.toLowerCase() === "click here")) {
      await update(conn, id, null, stopFields(REPLY.linkMissing));
      return "payment link missing";
    }

    const sent = await sendTemplateMail(row, "followup", body, thread);
    const count = row.followUps + 1;
    const next = isEscalationCount(count) ? await nextContact(conn, row) : null;
    await record(conn, async () => {
      await update(conn, id, null, {
        No_Of_Follow_Ups: count,
        Mail_Sent_Timestamp: sent.at,
        Subject: sent.subject,
        RFC_ID: sent.rfcId,
        Follow_Up_Template: pickFollowUpTemplate(count),
        Next_Mail_Timestamp: nextBusinessDays(sent.at, intervalFor(row, events, now), row.snoozeTill),
        ...(next && { Email: next.email }),
        // A person decides whether to go on: after every 10th mail, and before a CXO is written to.
        ...(isInterruptCount(count) && stopFields(REPLY.tenDone)),
        ...(next?.code[0].toUpperCase() === "C" && stopFields(REPLY.cxo)),
      });
      await stampPocRows(conn, row, sent.at, false);
    });
    return "sent";
  });
}

/** First contact after the current recipient, in the order they are approached, who has an email address. */
async function nextContact(conn: PoolConnection, row: MailRow): Promise<Contact | null> {
  const contacts = await rankedContacts(conn, row.uid);
  const current = new Set(addressesIn(row.email));
  const at = contacts.findLastIndex((c) => addressesIn(c.email).some((a) => current.has(a)));
  return contacts.slice(at + 1).find((c) => addressesIn(c.email).length > 0 && !addressesIn(c.email).some((a) => current.has(a))) ?? null;
}

/** Reply, bounce or forward since our last mail (or since someone restarted follow-ups after an earlier one). */
async function customerOutcome(row: MailRow, thread: GmailMessage[], events: { text: string; at: Date }[]) {
  const since = new Date(Math.max(row.mailSent?.getTime() ?? 0, lastStart(events)?.getTime() ?? 0));
  const inThread = threadOutcome(thread, since);
  if (inThread) return inThread;

  // The customer forwarded our mail to us as a new conversation.
  const base = buildSubject(row.invoiceNumber).toLowerCase();
  const ids = await searchThreads(`subject:${JSON.stringify(row.invoiceNumber)} newer_than:90d`, 10);
  for (const other of await Promise.all(ids.filter((x) => x !== thread[0]?.threadId).map(getThread))) {
    const first = other[0];
    if (
      first &&
      first.date > since &&
      /^\s*(fwd?|fw)\s*:/i.test(first.subject) &&
      first.subject.toLowerCase().includes(base) &&
      isCustomer(first.from)
    ) {
      return "replied";
    }
  }
  return null;
}

/* ───────────────────────── Preview edits ───────────────────────── */

/** An empty body goes back to the template. */
export async function storeBody(conn: PoolConnection, id: number, kind: Kind, html: string, actor: Actor) {
  if (html.length > 500_000) throw new TrackerError("The mail is too long.");
  await update(conn, id, actor, {
    [kind === "initial" ? "Initial_Send_Mail_Body" : "Follow_Up_Mail_Body"]: htmlToText(html) ? cleanBody(html) : null,
  });
}

/* ───────────────────────── Background jobs ───────────────────────── */

const RUN_LIMIT_MS = 240_000;
/** The same rule as isFinalized() */
const NOT_FINAL = "REPLACE(REPLACE(LOWER(COALESCE(Final_Status, '')), ' ', ''), '-', '') IN ('', 'pending', 'followup')";

export type JobResult = { job: string; checked: number; results: Record<string, number>; errors: string[] };

/** Runs a batch one by one; one failing invoice never stops the rest. */
async function runBatch(job: string, ids: number[], one: (id: number) => Promise<string>): Promise<JobResult> {
  const started = Date.now();
  const out: JobResult = { job, checked: 0, results: {}, errors: [] };
  for (const id of ids) {
    if (Date.now() - started > RUN_LIMIT_MS) break;
    out.checked++;
    try {
      const r = await one(id);
      out.results[r] = (out.results[r] ?? 0) + 1;
    } catch (err) {
      if (!(err instanceof TrackerError)) console.error(`[${job}] row ${id}`, err);
      out.errors.push(`row ${id}: ${err instanceof TrackerError ? err.message : "unexpected error, see the server log"}`);
    }
  }
  return out;
}

const idsOf = (rows: RowDataPacket[]) => rows.map((r) => Number(r.id));

/** Scheduled first mails whose region is open now. */
export async function runPendingMails(): Promise<JobResult> {
  const regions = openRegions(new Date());
  if (!regions.length) return { job: "pending-mails", checked: 0, results: {}, errors: [] };
  assertMailReady();
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id FROM Followup_console
      WHERE Send_Mail = 1 AND COALESCE(RFC_ID, '') = '' AND First_Mail_Sent_Timestamp IS NULL AND Mail_Sent_Timestamp IS NULL
        AND COALESCE(Email, '') <> '' AND COALESCE(Mail_Template, '') <> '' AND Region IN (?) AND ${NOT_FINAL}
        AND (Snooze_Till IS NULL OR Snooze_Till < NOW()) AND (Next_Mail_Timestamp IS NULL OR Next_Mail_Timestamp <= NOW())
      ORDER BY id LIMIT 50`,
    [regions],
  );
  return runBatch("pending-mails", idsOf(rows), async (id) => ((await sendFirstMail(id, null)).waitingFor ? "waiting" : "sent"));
}

/** Follow-ups that are due and whose region is open now. */
export async function runFollowUps(): Promise<JobResult> {
  assertMailReady();
  const regions = openRegions(new Date());
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id FROM Followup_console
      WHERE Start_Follow_Up = 1 AND Stop_Follow_Up = 0 AND Next_Mail_Timestamp <= NOW() AND ${NOT_FINAL}
        AND (Snooze_Till IS NULL OR Snooze_Till < NOW()) AND (COALESCE(Region, '') = '' OR Region IN (?))
      ORDER BY Next_Mail_Timestamp, id LIMIT 100`,
    [regions.length ? regions : [""]],
  );
  return runBatch("follow-ups", idsOf(rows), sendFollowUp);
}

/** Stops the automation of every invoice the customer answered, forwarded or that bounced. */
export async function runReplyWatch(): Promise<JobResult> {
  assertMailReady();
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id FROM Followup_console
      WHERE COALESCE(RFC_ID, '') <> '' AND ${NOT_FINAL} AND Mail_Sent_Timestamp > DATE_SUB(NOW(), INTERVAL 120 DAY)
        AND ((Start_Follow_Up = 1 AND Stop_Follow_Up = 0) OR COALESCE(Reply_Status, '') NOT IN (?))
      ORDER BY Mail_Sent_Timestamp DESC LIMIT 200`,
    [[REPLY.replied, REPLY.bounced]],
  );
  return runBatch("reply-watch", idsOf(rows), (id) =>
    withMailLock(id, async (conn) => {
      const row = await readMailRow(conn, id);
      const outcome = await customerOutcome(row, await findThread(row.rfcId), await readEvents(conn, row.invoiceNumber));
      if (!outcome) return "no change";
      await update(conn, id, null, stopFields(outcome === "replied" ? REPLY.replied : REPLY.bounced));
      return outcome;
    }),
  );
}
