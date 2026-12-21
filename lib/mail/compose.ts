import "server-only";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { formatAmount, formatDate } from "@/components/tracker-utils";
import { db } from "../db";
import { TrackerError, s } from "../tracker-db";
import { mailConfig } from "./gmail";

type Conn = Pick<PoolConnection, "query">;

export type MailTemplate = { code: string; label: string; hasPaymentLink: boolean; needsName: boolean };

export async function listTemplates(): Promise<MailTemplate[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT Code, Case_Label, Body, Alt_Body FROM Mail_Templates WHERE Is_Active = 1 ORDER BY Code",
  );
  return rows.map((r) => ({
    code: s(r.Code),
    label: s(r.Case_Label),
    hasPaymentLink: s(r.Alt_Body) !== "",
    needsName: /<\s*recipient name\s*>/i.test(`${s(r.Body)}${s(r.Alt_Body)}`),
  }));
}

async function templateText(conn: Conn, code: string, paymentLink: boolean): Promise<string> {
  const [rows] = await conn.query<RowDataPacket[]>(
    "SELECT Body, Alt_Body FROM Mail_Templates WHERE Code = ? AND Is_Active = 1",
    [code],
  );
  if (!rows[0]) throw new TrackerError(`Mail template ${code} was not found or is not active.`);
  return (paymentLink && s(rows[0].Alt_Body)) || String(rows[0].Body ?? "");
}

export const escapeHtml = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type Placeholders = Record<string, string>;

export function placeholdersFor(row: {
  currency: string;
  amount: number | null;
  invoiceNumber: string;
  invoiceDate: string | null;
  dueDays: number | null;
  recipientName: string;
}): Placeholders {
  return {
    amount: row.amount == null ? "" : formatAmount(row.currency, row.amount),
    "invoice number": row.invoiceNumber,
    "invoice date": row.invoiceDate ? formatDate(row.invoiceDate) : "",
    overdue: row.dueDays == null ? "" : String(Math.max(0, row.dueDays)),
    "recipient name": row.recipientName,
  };
}

/** Placeholders start with a capital letter, as in <Invoice Number>; real HTML tags in the templates are lower case. */
const TOKEN = /<\s*([A-Z][A-Za-z ]*?)\s*>/g;

/** Template with its placeholders filled in, as HTML. A placeholder without a value stays visible, like <Renewal Date>. */
export async function renderTemplate(
  conn: Conn,
  code: string,
  paymentLink: boolean,
  values: Placeholders,
): Promise<string> {
  const source = await templateText(conn, code, paymentLink);
  return source
    .replace(TOKEN, (_, name: string) => escapeHtml(values[name.toLowerCase().replace(/\s+/g, " ")] || `<${name}>`))
    .replace(/\r?\n/g, "<br>");
}

/** Placeholders still waiting for a value. A mail that has any is never sent. */
export function unfilledPlaceholders(html: string): string[] {
  return Array.from(new Set(Array.from(htmlToText(html).matchAll(TOKEN), (m) => m[1])));
}

/** Drops anything active from an edited body. The preview also shows it in a sandbox where scripts can't run. */
export function cleanBody(html: string): string {
  return html
    .replace(/<(script|style|iframe|object|embed|form)\b[\s\S]*?(<\/\1\s*>|$)/gi, "")
    .replace(/<\/?(script|style|iframe|object|embed|form|input|button|meta|link|base)\b[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["']?)\s*(javascript|vbscript|data):[^"'>\s]*\2/gi, '$1="#"')
    .trim();
}

export function htmlToText(html: string): string {
  return html
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, url: string, label: string) =>
      label.includes(url) ? label : `${label} (${url})`,
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/gi, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The same for every template and never changed. */
export const buildSubject = (invoiceNumber: string) =>
  `❗Urgent Notice: Payment Overdue- Tracxn invoice - ${invoiceNumber}`;

/** Bare lower-case addresses in a header or a stored list. */
export const addressesIn = (v: string): string[] =>
  (v.match(/[^\s<>,;"']+@[^\s<>,;"']+/g) ?? []).map((x) => x.toLowerCase());

/** The invoice's Cc plus the always-Cc addresses, without repeats and without anyone already in To. */
export function buildCc(to: string[], ...lists: string[][]): string[] {
  const skip = new Set(to);
  return Array.from(new Set(lists.flat())).filter((x) => !skip.has(x));
}

export const isInternal = (address: string) => address.endsWith(`@${mailConfig().internalDomain}`);
