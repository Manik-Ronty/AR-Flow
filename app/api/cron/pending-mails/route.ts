import { cronJob } from "@/lib/cron";
import { runPendingMails } from "@/lib/mail/send";

export const maxDuration = 300;

/** Sends the scheduled first mails whose region is inside its sending hours. */
export async function GET(request: Request) {
  return cronJob(request, runPendingMails);
}

export const POST = GET;
