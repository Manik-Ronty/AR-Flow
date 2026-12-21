import "server-only";
import { createSign, randomUUID } from "node:crypto";
import { TrackerError } from "../tracker-db";

/**
 * Settings, all from the environment (.env.local):
 *   MAIL_FROM            shared address the mails are sent as; also used as Reply-To
 *   MAIL_CC_ALWAYS       addresses copied on every mail, comma separated
 *   MAIL_INTERNAL_DOMAIN company domain; mails from it are never counted as customer replies (default tracxn.com)
 * and one way to sign in to the mailbox (scopes gmail.send + gmail.readonly):
 *   GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN
 *   or GOOGLE_SA_EMAIL, GOOGLE_SA_PRIVATE_KEY (domain-wide delegation) and GMAIL_MAILBOX
 */
export function mailConfig() {
  const env = (name: string) => process.env[name]?.trim() ?? "";
  const list = (v: string) => v.toLowerCase().split(/[,;\s]+/).filter(Boolean);
  return {
    from: env("MAIL_FROM").toLowerCase(),
    ccAlways: list(env("MAIL_CC_ALWAYS")),
    internalDomain: (env("MAIL_INTERNAL_DOMAIN") || "tracxn.com").toLowerCase().replace(/^@/, ""),
    clientId: env("GMAIL_CLIENT_ID"),
    clientSecret: env("GMAIL_CLIENT_SECRET"),
    refreshToken: env("GMAIL_REFRESH_TOKEN"),
    saEmail: env("GOOGLE_SA_EMAIL"),
    saKey: env("GOOGLE_SA_PRIVATE_KEY").replace(/\\n/g, "\n"),
    mailbox: env("GMAIL_MAILBOX"),
  } as const;
}

/** Throws a message for the user when mails can't be sent with the current settings. */
export function assertMailReady() {
  const c = mailConfig();
  if (!c.from) throw new TrackerError("MAIL_FROM is not set.");
  if (!(c.clientId && c.clientSecret && c.refreshToken) && !(c.saEmail && c.saKey && c.mailbox)) {
    throw new TrackerError("The Gmail sign-in is not set up.");
  }
}

/* ───────────────────────── Sign-in and requests ───────────────────────── */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const SCOPES = "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly";
const TIMEOUT_MS = 30_000;

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    // Trying again is safe: a mail that did go out is found by its SEND_TAG.
    throw new TrackerError("Gmail did not answer. Try again in a moment.");
  }
}

let cachedToken: { value: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const c = mailConfig();
  let form: Record<string, string>;
  if (c.refreshToken) {
    form = {
      grant_type: "refresh_token",
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
    };
  } else {
    const now = Math.floor(Date.now() / 1000);
    const part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const body = `${part({ alg: "RS256", typ: "JWT" })}.${part({
      iss: c.saEmail,
      sub: c.mailbox,
      scope: SCOPES,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = createSign("RSA-SHA256").update(body).sign(c.saKey, "base64url");
    form = { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${body}.${signature}` };
  }
  const res = await request(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams(form),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) {
    throw new TrackerError(`Gmail sign-in failed (${data.error ?? res.status}).`);
  }
  cachedToken = { value: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return cachedToken.value;
}

async function gmail<T>(path: string, body?: object): Promise<T> {
  const res = await request(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${await accessToken()}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new TrackerError(`Gmail refused the request: ${data?.error?.message ?? res.status}`);
  }
  return (await res.json()) as T;
}

/* ───────────────────────── Reading ───────────────────────── */

export type GmailMessage = {
  id: string;
  threadId: string;
  date: Date;
  subject: string;
  from: string;
  to: string;
  cc: string;
  bcc: string;
  replyTo: string;
  messageId: string;
  references: string;
  /** Our own SEND_TAG header, "" on every other mail */
  sendTag: string;
  html: string;
};

/** Marks each mail we send, so a mail that went out but couldn't be recorded is recognised instead of sent twice. */
const SEND_TAG = "X-ARFlow-Send";

type Part = { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string }; parts?: Part[] };
type RawMessage = { id: string; threadId: string; internalDate: string; payload: Part };

function bodyOf(part: Part, type: string): string {
  if (part.mimeType === type && !part.filename && part.body?.data) {
    return Buffer.from(part.body.data, "base64url").toString("utf8");
  }
  for (const p of part.parts ?? []) {
    const found = bodyOf(p, type);
    if (found) return found;
  }
  return "";
}

function parseMessage(m: RawMessage): GmailMessage {
  const h = (name: string) =>
    m.payload.headers?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value ?? "";
  const plain = () =>
    bodyOf(m.payload, "text/plain").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "<br>");
  return {
    id: m.id,
    threadId: m.threadId,
    date: new Date(Number(m.internalDate)),
    subject: h("Subject"),
    from: h("From"),
    to: h("To"),
    cc: h("Cc"),
    bcc: h("Bcc"),
    replyTo: h("Reply-To"),
    messageId: h("Message-ID"),
    references: h("References"),
    sendTag: h(SEND_TAG),
    html: bodyOf(m.payload, "text/html") || plain(),
  };
}

export async function getThread(threadId: string): Promise<GmailMessage[]> {
  const t = await gmail<{ messages?: RawMessage[] }>(`/threads/${encodeURIComponent(threadId)}?format=full`);
  return (t.messages ?? []).map(parseMessage).sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** Ids of the threads matching a Gmail search, newest first. */
export async function searchThreads(query: string, max = 10): Promise<string[]> {
  const r = await gmail<{ threads?: { id: string }[] }>(`/threads?maxResults=${max}&q=${encodeURIComponent(query)}`);
  return (r.threads ?? []).map((t) => t.id);
}

/** Messages of the thread a stored RFC_ID ("rfc822msgid:…") belongs to; [] when it no longer exists. */
export async function findThread(rfcId: string): Promise<GmailMessage[]> {
  if (!rfcId) return [];
  const [id] = await searchThreads(rfcId, 1);
  return id ? getThread(id) : [];
}

/** The mail is refused when the mailbox isn't allowed to send as MAIL_FROM. */
async function assertCanSendAs(from: string) {
  const { sendAs = [] } = await gmail<{
    sendAs?: { sendAsEmail: string; isPrimary?: boolean; verificationStatus?: string }[];
  }>("/settings/sendAs");
  const alias = sendAs.find((a) => a.sendAsEmail.toLowerCase() === from);
  if (!alias || (!alias.isPrimary && alias.verificationStatus && alias.verificationStatus !== "accepted")) {
    throw new TrackerError(`The mailbox has no "Send mail as" access to ${from}, so the mail was not sent.`);
  }
}

/* ───────────────────────── Sending ───────────────────────── */

export type OutgoingMail = {
  to: string[];
  cc: string[];
  subject: string;
  html: string;
  text: string;
  sendTag: string;
  /** Set to answer inside an existing thread */
  reply?: { threadId: string; messageId: string; references: string };
};

const oneLine = (v: string) => v.replace(/[\r\n]+/g, " ").trim();

/** RFC 2047 words of at most 75 characters, never cut inside a character. */
function encodeHeader(v: string): string {
  const words: string[] = [];
  let chunk = "";
  for (const ch of oneLine(v)) {
    if (Buffer.byteLength(chunk + ch) > 42) {
      words.push(chunk);
      chunk = "";
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join("\r\n ");
}

export function buildMime(mail: OutgoingMail, from: string): string {
  const boundary = `arflow_${randomUUID()}`;
  const part = (type: string, body: string) =>
    [
      `--${boundary}`,
      `Content-Type: ${type}; charset="UTF-8"`,
      "Content-Transfer-Encoding: base64",
      "",
      (Buffer.from(body).toString("base64").match(/.{1,76}/g) ?? []).join("\r\n"),
    ].join("\r\n");
  const headers = [
    `From: ${oneLine(from)}`,
    `Reply-To: ${oneLine(from)}`,
    `To: ${mail.to.map(oneLine).join(",\r\n ")}`,
    ...(mail.cc.length ? [`Cc: ${mail.cc.map(oneLine).join(",\r\n ")}`] : []),
    `Subject: ${encodeHeader(mail.subject)}`,
    ...(mail.reply
      ? [
          `In-Reply-To: ${oneLine(mail.reply.messageId)}`,
          `References: ${[...mail.reply.references.split(/\s+/).filter(Boolean).slice(-20), oneLine(mail.reply.messageId)].join("\r\n ")}`,
        ]
      : []),
    `${SEND_TAG}: ${oneLine(mail.sendTag)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  return `${headers.join("\r\n")}\r\n\r\n${part("text/plain", mail.text)}\r\n${part("text/html", mail.html)}\r\n--${boundary}--\r\n`;
}

/** Sends one mail and reads it back for the Message-ID Gmail gave it. */
export async function sendMail(mail: OutgoingMail): Promise<{ threadId: string; messageId: string }> {
  assertMailReady();
  const c = mailConfig();
  await assertCanSendAs(c.from);
  const sent = await gmail<{ id: string; threadId: string }>("/messages/send", {
    raw: Buffer.from(buildMime(mail, c.from)).toString("base64url"),
    ...(mail.reply && { threadId: mail.reply.threadId }),
  });
  const m = await gmail<RawMessage>(`/messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`);
  return { threadId: sent.threadId, messageId: parseMessage(m).messageId };
}
