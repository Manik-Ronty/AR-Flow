import "server-only";
import type { RowDataPacket } from "mysql2/promise";
import { db } from "./db";
import type { SessionUser } from "./auth";
import { canAccess, type PaneKey } from "./panes";

export type NavCounts = Partial<Record<PaneKey, number>>;

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const [[row]] = await db.query<RowDataPacket[]>(sql, params);
  return Number(row?.n ?? 0);
}

/**
 * Sidebar badge counts, one query per pane metric. Only panes the user can open are counted.
 * Ticket Console, Approvals and Queue have no tables yet, so they report 0
 * (badges hide at 0). Add their queries here when those modules exist.
 */
export async function getNavCounts(user: SessionUser): Promise<NavCounts> {
  const counts: NavCounts = {};
  await Promise.all([
    canAccess(user.role, "directory") &&
      count("SELECT COUNT(*) AS n FROM UID_Details").then((n) => (counts.directory = n)),
    // Same rule as isActionedStatus() in tracker-options: everything that isn't Paid… / Cancelled….
    canAccess(user.role, "email-tracker") &&
      count(
        `SELECT COUNT(*) AS n FROM Followup_console
          WHERE Final_Status IS NULL
             OR (LOWER(TRIM(Final_Status)) NOT LIKE 'paid%' AND LOWER(TRIM(Final_Status)) NOT LIKE 'cancel%')`,
      ).then((n) => (counts["email-tracker"] = n)),
  ]);
  return counts;
}
