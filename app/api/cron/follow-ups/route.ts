import { cronJob } from "@/lib/cron";
import { runFollowUps } from "@/lib/mail/send";

export const maxDuration = 300;

/** Sends the follow-ups that are due. Each thread is checked for a reply or bounce right before its mail goes out. */
export async function GET(request: Request) {
  return cronJob(request, runFollowUps);
}

export const POST = GET;
