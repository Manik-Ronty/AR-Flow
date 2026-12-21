import "server-only";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { isActiveStatus } from "./categories";
import { db } from "./db";
import { requireEmailTrackerAccess } from "./auth";
import { addressesIn, buildCc, buildSubject, listTemplates, type MailTemplate } from "./mail/compose";
import { mailConfig } from "./mail/gmail";
import { autoInterval, activeDaysSince, pickFollowUpTemplate, snoozedDays } from "./mail/schedule";
import { bodyFor, firstMailDone, queueFollowUp, readEvents, readMailRow, rescheduleFollowUp, sendFirstMail, storeBody } from "./mail/send";
import { TrackerError, inTransaction, insertComment, s, systemComment } from "./tracker-db";
import {
  CONTACT_TYPES,
  FINAL_STATUSES,
  MAX_INTERVAL_DAYS,
  POC_SECTIONS,
  REGIONS,
  REPLY_STATUSES,
  SNOOZE_PREFIX,
  isActionedStatus,
} from "./tracker-options";

/* ───────────────────────── Types ───────────────────────── */

/** Timestamps are ISO instants (UTC); invoiceDate / dueDate are plain YYYY-MM-DD dates. */
export type TrackerRow = {
  id: number;
  invoiceNumber: string;
  invoiceDate: string | null;
  dueDate: string | null;
  uid: number | null;
  accountName: string;
  currency: string;
  amount: number | null;
  amountExclGstInr: number | null;
  /** Calculated from Due_Date on every read (there is no stored column). Negative = not due yet. */
  overdueDays: number | null;
  /** Days since Invoice_Date, also calculated on every read. */
  ageDays: number | null;
  invoiceStatus: string;
  customerClassification: string;
  region: string;
  email: string;
  cc: string;
  sendMail: boolean;
  mailTemplate: string;
  rfcId: string;
  startFollowUp: boolean;
  stopFollowUp: boolean;
  followUpInterval: number | null;
  nextMailTimestamp: string | null;
  noOfFollowUps: number;
  mailSentTimestamp: string | null;
  firstMailSentTimestamp: string | null;
  replyStatus: string;
  /** "" = not finalized */
  finalStatus: string;
  snoozeTill: string | null;
  comment: string;
  /** Before the first mail: set = follow-ups start with it. Afterwards: the last follow-up template used. */
  followUpTemplate: string;
  paymentLinkIncluded: boolean;
  recipientName: string;
  userName: string;
  createdAt: string | null;
  updatedAt: string | null;
  isActioned: boolean;
  isSnoozed: boolean;
  /** The contact to try next: earliest due POC_Comments row that has no comment yet. */
  nextAction: { contactType: string; dueOn: string } | null;
};

export type TrackerComment = { id: number; userName: string; text: string; createdAt: string | null };

/** One contact of an invoice (POC_Comments), with the person's details from Contact_Details. */
export type PocAction = {
  id: number;
  pocCode: string;
  contactType: string;
  name: string;
  /** Email address, phone number or profile link, depending on contactType. */
  value: string;
  source: string;
  status: string;
  comment: string;
  dueOn: string | null;
  userName: string;
  updatedAt: string | null;
};

/** Someone at the account who can receive the mail. */
export type MailContact = { email: string; name: string; designation: string; category: string };

export type MailDraft = {
  email: string;
  cc: string;
  /** Template of the first mail; follow-ups pick theirs by how many were sent */
  mailTemplate: string;
  region: string;
  /** null = automatic */
  followUpInterval: number | null;
  paymentLinkIncluded: boolean;
  /** Start follow-ups together with the first mail */
  alsoFollowUp: boolean;
  recipientName: string;
};

/** What the mail window needs besides the invoice itself. */
export type MailPopupInfo = {
  contacts: MailContact[];
  /** Choices for the first mail; for follow-ups just the one that goes next */
  templates: MailTemplate[];
  autoInterval: number;
};

export type MailPreview = { to: string; cc: string; subject: string; html: string };

export type PocActionEdit = { status?: string; comment?: string };

export { TrackerError };

/* ───────────────────────── Helpers ───────────────────────── */

const num = (v: unknown) => (v == null ? null : Number(v));
const iso = (v: unknown) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v.toISOString() : null);

/** Trimmed text or null; rejects (rather than cuts) text that is too long. */
function text(v: unknown, max: number, label: string): string | null {
  const t = s(v);
  if (t.length > max) throw new TrackerError(`${label} is too long (max ${max} characters).`);
  return t || null;
}

function validId(id: unknown): number {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) throw new TrackerError("Invalid row id.");
  return n;
}

function validEnum<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  const t = s(value).toLowerCase();
  const match = allowed.find((x) => x.toLowerCase() === t);
  if (!match) throw new TrackerError(`Unknown ${label} "${s(value)}".`);
  return match;
}

/** Normalises a comma/semicolon separated list of addresses. */
function emailList(v: unknown, label: string): string | null {
  const parts = s(v)
    .split(/[,;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const bad = parts.find((x) => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x));
  if (bad) throw new TrackerError(`${label}: "${bad}" is not a valid email address.`);
  return text(parts.join(", "), 5000, label);
}

/* ───────────────────────── READ ───────────────────────── */

// The session time zone is India (lib/db.ts), so CURDATE() rolls over at Indian midnight.
const TRACKER_COLS = `id, Invoice_Number, DATE_FORMAT(Invoice_Date, '%Y-%m-%d') AS invoice_date,
  DATE_FORMAT(Due_Date, '%Y-%m-%d') AS due_date, DATEDIFF(CURDATE(), Due_Date) AS overdue_days,
  DATEDIFF(CURDATE(), Invoice_Date) AS age_days,
  UID, Account_Name, Currency, Amount, Amount_Excl_GST_INR, Invoice_Status, Customer_Classification, Region,
  Email, Cc, Send_Mail, Mail_Template, RFC_ID, Start_Follow_Up, Stop_Follow_Up, Follow_Up_Interval,
  Next_Mail_Timestamp, No_Of_Follow_Ups, Mail_Sent_Timestamp, First_Mail_Sent_Timestamp,
  Reply_Status, Final_Status, Snooze_Till, Comment,
  Follow_Up_Template, Payment_Link_Included, Recipient_Name, User_Name, created_at, updated_at`;

function rowToTracker(r: RowDataPacket, nextAction: TrackerRow["nextAction"]): TrackerRow {
  const finalStatus = s(r.Final_Status);
  const snoozeTill = iso(r.Snooze_Till);
  return {
    id: Number(r.id),
    invoiceNumber: s(r.Invoice_Number),
    invoiceDate: r.invoice_date ?? null,
    dueDate: r.due_date ?? null,
    uid: num(r.UID),
    accountName: s(r.Account_Name),
    currency: s(r.Currency),
    amount: num(r.Amount),
    amountExclGstInr: num(r.Amount_Excl_GST_INR),
    overdueDays: num(r.overdue_days),
    ageDays: num(r.age_days),
    invoiceStatus: s(r.Invoice_Status),
    customerClassification: s(r.Customer_Classification),
    region: s(r.Region),
    email: s(r.Email),
    cc: s(r.Cc),
    sendMail: Boolean(r.Send_Mail),
    mailTemplate: s(r.Mail_Template),
    rfcId: s(r.RFC_ID),
    startFollowUp: Boolean(r.Start_Follow_Up),
    stopFollowUp: Boolean(r.Stop_Follow_Up),
    followUpInterval: num(r.Follow_Up_Interval),
    nextMailTimestamp: iso(r.Next_Mail_Timestamp),
    noOfFollowUps: Number(r.No_Of_Follow_Ups ?? 0),
    mailSentTimestamp: iso(r.Mail_Sent_Timestamp),
    firstMailSentTimestamp: iso(r.First_Mail_Sent_Timestamp),
    replyStatus: s(r.Reply_Status),
    finalStatus,
    snoozeTill,
    comment: s(r.Comment),
    followUpTemplate: s(r.Follow_Up_Template),
    paymentLinkIncluded: Boolean(r.Payment_Link_Included),
    recipientName: s(r.Recipient_Name),
    userName: s(r.User_Name),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    isActioned: isActionedStatus(finalStatus),
    isSnoozed: snoozeTill != null && Date.parse(snoozeTill) > Date.now(),
    nextAction,
  };
}

const SECTION_CODES = POC_SECTIONS.map((x) => x.prefixes).join("");
const typeRank = (type: string) => {
  const i = CONTACT_TYPES.findIndex((x) => x.toLowerCase() === type.toLowerCase());
  return i < 0 ? CONTACT_TYPES.length : i;
};

/** Next action per invoice; pass an invoice number to look at just that one. */
async function readNextActions(invoiceNumber?: string): Promise<Map<string, NonNullable<TrackerRow["nextAction"]>>> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT Invoice_no, Contact_Type, DATE_FORMAT(Comment_Due_on, '%Y-%m-%d') AS due_on
       FROM POC_Comments
      WHERE Comment_Due_on IS NOT NULL AND TRIM(COALESCE(Poc_Comment, '')) = '' AND TRIM(COALESCE(Left_Status, '')) = ''
        AND LOCATE(UPPER(LEFT(TRIM(Poc_code), 1)), ?) > 0 AND TRIM(Poc_code) <> ''
        ${invoiceNumber === undefined ? "" : "AND Invoice_no = ?"}`,
    invoiceNumber === undefined ? [SECTION_CODES] : [SECTION_CODES, invoiceNumber],
  );
  const next = new Map<string, NonNullable<TrackerRow["nextAction"]>>();
  for (const r of rows) {
    const key = s(r.Invoice_no);
    const candidate = { contactType: s(r.Contact_Type), dueOn: String(r.due_on) };
    const cur = next.get(key);
    if (
      !cur ||
      candidate.dueOn < cur.dueOn ||
      (candidate.dueOn === cur.dueOn && typeRank(candidate.contactType) < typeRank(cur.contactType))
    ) {
      next.set(key, candidate);
    }
  }
  return next;
}

/** All rows, plus the server time they were read at (keeps date comparisons identical on first render). */
export async function getTracker(): Promise<{ rows: TrackerRow[]; readAt: number }> {
  await requireEmailTrackerAccess();
  const [[rows], next] = await Promise.all([
    db.query<RowDataPacket[]>(`SELECT ${TRACKER_COLS} FROM Followup_console ORDER BY overdue_days DESC, id`),
    readNextActions(),
  ]);
  return { rows: rows.map((r) => rowToTracker(r, next.get(s(r.Invoice_Number)) ?? null)), readAt: Date.now() };
}

export async function getTrackerRow(idInput: number): Promise<TrackerRow | null> {
  await requireEmailTrackerAccess();
  const [rows] = await db.query<RowDataPacket[]>(`SELECT ${TRACKER_COLS} FROM Followup_console WHERE id = ?`, [
    validId(idInput),
  ]);
  if (!rows[0]) return null;
  const invoice = s(rows[0].Invoice_Number);
  return rowToTracker(rows[0], (await readNextActions(invoice)).get(invoice) ?? null);
}

/** Oldest first. Ordered by time, not id: TiDB auto-increment ids are unique but not always in time order. */
export async function getComments(invoiceNumber: string): Promise<TrackerComment[]> {
  await requireEmailTrackerAccess();
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, User_Name, Comment_Text, Comment_Timestamp FROM Collection_comments
      WHERE Invoice_Number = ? ORDER BY Comment_Timestamp, id`,
    [s(invoiceNumber)],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    userName: s(r.User_Name),
    text: s(r.Comment_Text),
    createdAt: iso(r.Comment_Timestamp),
  }));
}

const VALUE_COLUMN: Record<string, string> = {
  email: "Email",
  phone: "Phone",
  linkedin: "Linked_in",
  telegram: "Telegram",
  twitter: "Twitter",
};

/** Contacts to work through on one invoice. People who left the company are hidden. */
export async function getPocNextActions(invoiceNumber: string): Promise<PocAction[]> {
  await requireEmailTrackerAccess();
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.id, p.Poc_code, p.Contact_Type, p.Status, p.Poc_Comment, p.User_Name, p.updated_at,
            DATE_FORMAT(p.Comment_Due_on, '%Y-%m-%d') AS due_on,
            c.Name, c.Source_Poc, c.Email, c.Phone, c.Linked_in, c.Telegram, c.Twitter
       FROM POC_Comments p
       LEFT JOIN Contact_Details c ON c.UID = p.UID AND c.poc_code = p.Poc_code
      WHERE p.Invoice_no = ? AND TRIM(COALESCE(p.Left_Status, '')) = ''
      ORDER BY p.id`,
    [s(invoiceNumber)],
  );
  const list = Array.from(new Map(rows.map((r) => [Number(r.id), r])).values()).map((r) => ({
    id: Number(r.id),
    pocCode: s(r.Poc_code),
    contactType: s(r.Contact_Type),
    name: s(r.Name),
    value: s(r[VALUE_COLUMN[s(r.Contact_Type).toLowerCase()] ?? ""]),
    source: s(r.Source_Poc),
    status: s(r.Status),
    comment: s(r.Poc_Comment),
    dueOn: r.due_on ?? null,
    userName: s(r.User_Name),
    updatedAt: iso(r.updated_at),
  }));
  return list.sort(
    (a, b) =>
      a.pocCode.localeCompare(b.pocCode, "en", { numeric: true }) || typeRank(a.contactType) - typeRank(b.contactType),
  );
}

/** Contacts of the invoice's account that have an email address and haven't left. */
async function getMailContacts(invoiceNumber: string): Promise<MailContact[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT c.Email, c.Name, c.Designation, c.POC_category, c.Status_in_Org
       FROM Followup_console f JOIN Contact_Details c ON c.UID = f.UID
      WHERE f.Invoice_Number = ? AND TRIM(COALESCE(c.Email, '')) <> ''
      ORDER BY c.POC_category, c.poc_code, c.id`,
    [s(invoiceNumber)],
  );
  const seen = new Set<string>();
  const out: MailContact[] = [];
  for (const r of rows) {
    const email = s(r.Email);
    if (!isActiveStatus(s(r.Status_in_Org)) || seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());
    out.push({ email, name: s(r.Name), designation: s(r.Designation), category: s(r.POC_category) || "Other" });
  }
  return out;
}

export async function getMailPopupInfo(idInput: number): Promise<MailPopupInfo> {
  await requireEmailTrackerAccess();
  const row = await readMailRow(db, validId(idInput));
  const [contacts, all, events] = await Promise.all([
    getMailContacts(row.invoiceNumber),
    listTemplates(),
    readEvents(db, row.invoiceNumber),
  ]);
  const next = pickFollowUpTemplate(row.followUps + 1);
  const first = row.firstMailSent ?? row.mailSent;
  const now = new Date();
  return {
    contacts,
    templates: all.filter((x) => (firstMailDone(row) ? x.code === next : x.code.startsWith("EMAIL_TEMP_"))),
    autoInterval: autoInterval(first ? activeDaysSince(first, snoozedDays(events, now), now) : 0),
  };
}

/** The next mail exactly as it would be sent with this draft, which doesn't have to be saved yet. */
export async function previewMail(idInput: number, draft: MailDraft): Promise<MailPreview> {
  await requireEmailTrackerAccess();
  const row = await readMailRow(db, validId(idInput));
  const kind = firstMailDone(row) ? "followup" : "initial";
  const template = kind === "initial" ? s(draft.mailTemplate) : row.mailTemplate;
  const to = Array.from(new Set(addressesIn(s(draft.email))));
  const paymentLink = draft.paymentLinkIncluded === true;
  const recipientName = s(draft.recipientName);
  const changed = template !== row.mailTemplate || paymentLink !== row.paymentLink || recipientName !== row.recipientName;
  return {
    to: to.join(", "),
    cc: buildCc(to, addressesIn(s(draft.cc)), mailConfig().ccAlways).join(", "),
    subject: buildSubject(row.invoiceNumber),
    html: await bodyFor(
      db,
      { ...row, mailTemplate: template, paymentLink, recipientName, ...(changed && { initialBody: "", followUpBody: "" }) },
      kind,
    ),
  };
}

/* ───────────────────────── WRITE: internals (take a connection) ───────────────────────── */

type LockedRow = {
  invoiceNumber: string;
  finalStatus: string;
  sendMail: boolean;
  running: boolean;
  mailSent: boolean;
  snoozed: boolean;
};

/** Locks the row so checks and the following UPDATE see the same state. */
async function lockRow(conn: PoolConnection, id: number): Promise<LockedRow> {
  const [rows] = await conn.query<RowDataPacket[]>(
    `SELECT Invoice_Number, Email, Final_Status, Send_Mail, Start_Follow_Up, Stop_Follow_Up,
            Mail_Sent_Timestamp, First_Mail_Sent_Timestamp, Snooze_Till
       FROM Followup_console WHERE id = ? FOR UPDATE`,
    [id],
  );
  const r = rows[0];
  if (!r) throw new TrackerError("This invoice was not found. Reload the page.");
  return {
    invoiceNumber: s(r.Invoice_Number),
    finalStatus: s(r.Final_Status),
    sendMail: Boolean(r.Send_Mail),
    running: Boolean(r.Start_Follow_Up) && !r.Stop_Follow_Up,
    mailSent: r.Mail_Sent_Timestamp != null || r.First_Mail_Sent_Timestamp != null,
    snoozed: r.Snooze_Till != null,
  };
}

/* ───────────────────────── WRITE: public API ───────────────────────── */

/** "" clears it. Any final status also turns off everything the mail engine reads, so the invoice isn't chased. */
export async function setFinalStatus(idInput: number, status: string): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  const value = s(status) ? validEnum(status, FINAL_STATUSES, "final status") : null;

  await inTransaction(async (conn) => {
    const row = await lockRow(conn, id);
    if (row.finalStatus === (value ?? "")) return;
    await conn.query<ResultSetHeader>(
      `UPDATE Followup_console SET Final_Status = ?, User_Name = ?
         ${value ? ", Start_Follow_Up = 0, Stop_Follow_Up = 1, Send_Mail = 0" : ""}
        WHERE id = ?`,
      [value, user.email, id],
    );
    await systemComment(conn, id, user, value ? `Final status set to ${value}` : "Final status cleared");
  });
}

export async function setReplyStatus(idInput: number, status: string): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  const value = validEnum(status, REPLY_STATUSES, "reply status");
  await inTransaction(async (conn) => {
    await lockRow(conn, id);
    await conn.query<ResultSetHeader>("UPDATE Followup_console SET Reply_Status = ?, User_Name = ? WHERE id = ?", [
      value,
      user.email,
      id,
    ]);
  });
}

export async function stopFollowUp(idInput: number): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  await inTransaction(async (conn) => {
    const row = await lockRow(conn, id);
    await conn.query<ResultSetHeader>(
      "UPDATE Followup_console SET Start_Follow_Up = 0, Stop_Follow_Up = 1, User_Name = ? WHERE id = ?",
      [user.email, id],
    );
    if (row.running) await systemComment(conn, id, user, "Follow-up Paused");
  });
}

/** Takes back a mail that is queued but not sent yet, and the follow-up queued with it. */
export async function cancelScheduledMail(idInput: number): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  await inTransaction(async (conn) => {
    const row = await lockRow(conn, id);
    if (row.mailSent) throw new TrackerError("This mail was already sent. Reload the page.");
    await conn.query<ResultSetHeader>(
      "UPDATE Followup_console SET Send_Mail = 0, Start_Follow_Up = 0, Next_Mail_Timestamp = NULL, User_Name = ? WHERE id = ?",
      [user.email, id],
    );
    if (row.sendMail) await systemComment(conn, id, user, "Scheduled mail cancelled");
  });
}

/** POC_Comments.Snooze_Status is Yes / No for all contacts of the invoice. */
async function setPocSnooze(conn: PoolConnection, invoiceNumber: string, snoozed: boolean) {
  await conn.query<ResultSetHeader>("UPDATE POC_Comments SET Snooze_Status = ? WHERE Invoice_no = ?", [
    snoozed ? "Yes" : "No",
    invoiceNumber,
  ]);
}

const TOO_OLD = "Follow-up was not started: more than 90 days have passed since the first mail.";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Snoozes until the end of the given day (YYYY-MM-DD, India time). A comment is required.
 * followUp: true starts and false pauses follow-up; leave it out to keep it as it is.
 */
export async function setSnooze(idInput: number, date: string, comment: string, followUp?: boolean): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  const day = s(date);
  const till = new Date(/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T23:59:59+05:30` : NaN);
  if (Number.isNaN(till.getTime())) throw new TrackerError("Pick a snooze date.");
  if (till.getTime() <= Date.now()) throw new TrackerError("The snooze date can't be in the past.");
  if (till.getTime() > Date.now() + 5 * 365 * 86_400_000) throw new TrackerError("The snooze date is too far away.");
  const note = text(comment, 5000, "Comment");
  if (!note) throw new TrackerError("A comment is required to set a snooze.");

  let queued = true;
  await inTransaction(async (conn) => {
    const row = await lockRow(conn, id);
    await conn.query<ResultSetHeader>("UPDATE Followup_console SET Snooze_Till = ?, User_Name = ? WHERE id = ?", [
      till,
      user.email,
      id,
    ]);
    await setPocSnooze(conn, row.invoiceNumber, true);
    await insertComment(conn, id, user.email, SNOOZE_PREFIX + note);
    const [y, m, d] = day.split("-");
    await systemComment(conn, id, user, `Snoozed till ${d}-${MONTHS[Number(m) - 1]}-${y.slice(2)}`);

    if (followUp === false && row.running) {
      await conn.query<ResultSetHeader>(
        "UPDATE Followup_console SET Start_Follow_Up = 0, Stop_Follow_Up = 1 WHERE id = ?",
        [id],
      );
      await systemComment(conn, id, user, "Follow-up Paused");
    } else if (followUp && !row.running) {
      queued = await queueFollowUp(conn, id, user);
    } else {
      await rescheduleFollowUp(conn, id, user);
    }
  });
  if (!queued) throw new TrackerError(TOO_OLD);
}

export async function clearSnooze(idInput: number): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  await inTransaction(async (conn) => {
    const row = await lockRow(conn, id);
    if (!row.snoozed) return;
    await conn.query<ResultSetHeader>("UPDATE Followup_console SET Snooze_Till = NULL, User_Name = ? WHERE id = ?", [
      user.email,
      id,
    ]);
    await setPocSnooze(conn, row.invoiceNumber, false);
    await rescheduleFollowUp(conn, id, user);
    await systemComment(conn, id, user, "Snooze cleared");
  });
}

/** Stores what the next mail will use. Sends nothing. */
export async function saveMailDraft(idInput: number, draft: MailDraft): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  const email = emailList(draft.email, "Send to");
  if (!email) throw new TrackerError("Choose at least one recipient.");
  const cc = emailList(draft.cc, "Cc");
  const region = validEnum(draft.region, REGIONS, "region");
  const interval = draft.followUpInterval;
  if (interval !== null && (!Number.isSafeInteger(interval) || interval < 1 || interval > MAX_INTERVAL_DAYS)) {
    throw new TrackerError(`Interval must be a whole number of days from 1 to ${MAX_INTERVAL_DAYS}.`);
  }
  const paymentLink = draft.paymentLinkIncluded === true;
  const recipientName = text(draft.recipientName, 255, "Recipient name");
  const template = text(draft.mailTemplate, 50, "Template");
  const templates = await listTemplates();

  await inTransaction(async (conn) => {
    await lockRow(conn, id);
    const row = await readMailRow(conn, id);
    const first = !firstMailDone(row);
    if (first && !templates.some((x) => x.code === template && x.code.startsWith("EMAIL_TEMP_"))) {
      throw new TrackerError("Choose a mail template.");
    }
    // An edited body belongs to the set-up it was written for.
    const stale =
      (first && template !== row.mailTemplate) || paymentLink !== row.paymentLink || (recipientName ?? "") !== row.recipientName;
    await conn.query<ResultSetHeader>(
      `UPDATE Followup_console
          SET Email = ?, Cc = ?, Region = ?, Follow_Up_Interval = ?, Payment_Link_Included = ?, Recipient_Name = ?, User_Name = ?
              ${first ? ", Mail_Template = ?, Follow_Up_Template = ?" : ""}
              ${stale ? ", Initial_Send_Mail_Body = NULL, Follow_Up_Mail_Body = NULL" : ""}
        WHERE id = ?`,
      [
        ...[email, cc, region, interval, paymentLink ? 1 : 0, recipientName, user.email],
        ...(first ? [template, draft.alsoFollowUp === true ? pickFollowUpTemplate(1) : null] : []),
        id,
      ],
    );
    if (interval !== row.interval) await rescheduleFollowUp(conn, id, user);
  });
}

/** Keeps an edited mail body for this invoice's next mail; the template itself is not changed. */
export async function savePreviewBody(idInput: number, html: string): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  await inTransaction(async (conn) => {
    await lockRow(conn, id);
    const kind = firstMailDone(await readMailRow(conn, id)) ? "followup" : "initial";
    await storeBody(conn, id, kind, String(html ?? ""), user);
  });
}

/** Sends the first mail now, or schedules it when the region's sending hours are closed. */
export async function sendInitialMail(idInput: number): Promise<{ pendingWindow: string | null }> {
  const user = await requireEmailTrackerAccess();
  return { pendingWindow: (await sendFirstMail(validId(idInput), user)).waitingFor };
}

/** Switches follow-ups on; the background job sends them. */
export async function startFollowUp(idInput: number): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  const queued = await inTransaction(async (conn) => {
    await lockRow(conn, id);
    return queueFollowUp(conn, id, user);
  });
  if (!queued) throw new TrackerError(TOO_OLD);
}

export async function addComment(invoiceNumber: string, body: string): Promise<void> {
  const user = await requireEmailTrackerAccess();
  const value = text(body, 5000, "Comment");
  if (!value) throw new TrackerError("Write a comment first.");
  await inTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>("SELECT id FROM Followup_console WHERE Invoice_Number = ?", [
      s(invoiceNumber),
    ]);
    if (!rows[0]) throw new TrackerError("This invoice was not found. Reload the page.");
    await insertComment(conn, Number(rows[0].id), user.email, value);
  });
}

/** Updates only the given fields; returns the invoice so the caller can reload its list. */
export async function updatePocAction(idInput: number, edit: PocActionEdit): Promise<{ invoiceNumber: string }> {
  const user = await requireEmailTrackerAccess();
  const id = validId(idInput);
  const sets: string[] = [];
  const values: unknown[] = [];
  if (edit.status !== undefined) {
    sets.push("Status = ?");
    values.push(text(edit.status, 100, "Status"));
  }
  if (edit.comment !== undefined) {
    sets.push("Poc_Comment = ?");
    values.push(text(edit.comment, 5000, "Comment"));
  }
  if (!sets.length) throw new TrackerError("Nothing to save.");

  return inTransaction(async (conn) => {
    const [rows] = await conn.query<RowDataPacket[]>("SELECT Invoice_no FROM POC_Comments WHERE id = ? FOR UPDATE", [id]);
    if (!rows[0]) throw new TrackerError("This contact was not found. Reload the page.");
    await conn.query<ResultSetHeader>(`UPDATE POC_Comments SET ${sets.join(", ")}, User_Name = ? WHERE id = ?`, [
      ...values,
      user.email,
      id,
    ]);
    return { invoiceNumber: s(rows[0].Invoice_no) };
  });
}
