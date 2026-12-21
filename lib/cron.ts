import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { JobResult } from "./mail/send";
import { TrackerError } from "./tracker-db";

const digest = (v: string) => createHash("sha256").update(v).digest();

/**
 * Runs a background job for a scheduler that sends CRON_SECRET, either as "x-cron-secret: …" or "Authorization: Bearer …".
 * Without a CRON_SECRET in the environment every call is refused.
 */
export async function cronJob(request: Request, job: () => Promise<JobResult>): Promise<Response> {
  const given =
    request.headers.get("x-cron-secret") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (!secret || !timingSafeEqual(digest(given), digest(secret))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json(await job());
  } catch (err) {
    if (err instanceof TrackerError) return Response.json({ error: err.message }, { status: 503 });
    console.error("[cron]", err);
    return Response.json({ error: "The job failed. See the server log." }, { status: 500 });
  }
}
