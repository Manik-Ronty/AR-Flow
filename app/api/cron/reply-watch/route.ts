import { cronJob } from "@/lib/cron";
import { runReplyWatch } from "@/lib/mail/send";

export const maxDuration = 300;

/** Stops the automation of invoices the customer answered, forwarded or that bounced. */
export async function GET(request: Request) {
  return cronJob(request, runReplyWatch);
}

export const POST = GET;
