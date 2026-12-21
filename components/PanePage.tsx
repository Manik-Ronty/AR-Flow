import { Suspense } from "react";
import { connection } from "next/server";
import { getCurrentUser, hasPageAccess } from "@/lib/auth";
import { getNavCounts } from "@/lib/counts";
import { PANES, type PaneKey } from "@/lib/panes";
import AppShell from "./AppShell";
import AccessDenied from "./AccessDenied";

/** Server page for modules that aren't built yet: same shell, same server-side access check. */
export default function PanePage({ paneKey }: { paneKey: PaneKey }) {
  return (
    <Suspense fallback={<p style={{ padding: 24, fontFamily: "system-ui" }}>Loading…</p>}>
      <PaneContent paneKey={paneKey} />
    </Suspense>
  );
}

async function PaneContent({ paneKey }: { paneKey: PaneKey }) {
  await connection();
  const pane = PANES.find((p) => p.key === paneKey)!;
  const user = await getCurrentUser();
  if (!user) return <AccessDenied message="You're not signed in." />;
  if (!hasPageAccess(user, paneKey)) {
    return <AccessDenied message={`Your role doesn't include the ${pane.label} page.`} />;
  }
  const counts = await getNavCounts(user);

  return (
    <AppShell title={pane.label} user={user} counts={counts}>
      <div className="af-placeholder">
        <h2>{pane.label}</h2>
        <p>This module isn&apos;t built yet.</p>
      </div>
    </AppShell>
  );
}
