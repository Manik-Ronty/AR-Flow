import { Suspense } from "react";
import { connection } from "next/server";
import { getCurrentUser, hasPageAccess } from "@/lib/auth";
import { getNavCounts } from "@/lib/counts";
import { getTracker } from "@/lib/email-tracker";
import AccessDenied from "@/components/AccessDenied";
import EmailTrackerClient from "./EmailTrackerClient";

export const metadata = { title: "Email Tracker · ARFlow" };

/** Server Component: only fetches data (invoices + badge counts) and hands it to the client. */
export default function EmailTrackerPage() {
  return (
    <Suspense fallback={<p style={{ padding: 24, fontFamily: "system-ui" }}>Loading email tracker…</p>}>
      <TrackerData />
    </Suspense>
  );
}

async function TrackerData() {
  await connection(); // read fresh data on every request, never at build time
  const user = await getCurrentUser();
  if (!user) return <AccessDenied message="You're not signed in." />;
  if (!hasPageAccess(user, "email-tracker")) {
    return <AccessDenied message={`${user.email} doesn't have access to the Email Tracker page.`} />;
  }

  const [{ rows, readAt }, counts] = await Promise.all([getTracker(), getNavCounts(user)]);
  return <EmailTrackerClient rows={rows} readAt={readAt} counts={counts} user={user} />;
}
