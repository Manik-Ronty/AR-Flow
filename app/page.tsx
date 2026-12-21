import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { firstAllowedPane } from "@/lib/panes";
import AccessDenied from "@/components/AccessDenied";

// proxy.ts normally redirects "/" first; this is the fallback: land on the first allowed pane.
export default function Home() {
  return (
    <Suspense>
      <Landing />
    </Suspense>
  );
}

async function Landing() {
  await connection();
  const user = await getCurrentUser();
  const pane = firstAllowedPane(user?.role);
  if (!pane) return <AccessDenied message={user ? "Your role has no pages assigned." : "You're not signed in."} />;
  redirect(pane.route);
}
