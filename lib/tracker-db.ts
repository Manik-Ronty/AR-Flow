import "server-only";
import type { PoolConnection, ResultSetHeader } from "mysql2/promise";
import { db } from "./db";
import { SYSTEM_USER } from "./tracker-options";

/** Errors whose message is safe to show to the user. */
export class TrackerError extends Error {}

/** Who makes a change. null = a background job. */
export type Actor = { email: string; name: string } | null;
export const actorName = (actor: Actor) => actor?.email ?? SYSTEM_USER;

export const s = (v: unknown) => (v == null ? "" : String(v).trim());

export async function inTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

/** Copies invoice, UID and account from the tracker row, so a comment always belongs to a real invoice. */
export async function insertComment(conn: PoolConnection, id: number, author: string, body: string) {
  await conn.query<ResultSetHeader>(
    `INSERT INTO Collection_comments (Invoice_Number, UID, Customer_Name, User_Name, Comment_Text)
     SELECT Invoice_Number, UID, Account_Name, ?, ? FROM Followup_console WHERE id = ?`,
    [author, body, id],
  );
}

/** Automatic activity line, signed with the person who caused it (if anyone did). */
export const systemComment = (conn: PoolConnection, id: number, actor: Actor, body: string) =>
  insertComment(conn, id, actor ? `${SYSTEM_USER} · ${actor.name}` : SYSTEM_USER, body);
