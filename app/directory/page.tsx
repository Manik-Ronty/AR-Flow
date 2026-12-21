import { Suspense } from "react";
import { connection } from "next/server";
import { getCurrentUser, hasPageAccess } from "@/lib/auth";
import { getNavCounts } from "@/lib/counts";
import { getDirectory } from "@/lib/directory";
import AccessDenied from "@/components/AccessDenied";
import DirectoryClient from "./DirectoryClient";

export const metadata = { title: "Directory · ARFlow" };

/** Server Component: only fetches data (accounts + badge counts) and hands it to the client. */
export default function DirectoryPage({ searchParams }: PageProps<"/directory">) {
  return (
    <Suspense fallback={<p style={{ padding: 24, fontFamily: "system-ui" }}>Loading directory…</p>}>
      <DirectoryData searchParams={searchParams} />
    </Suspense>
  );
}

async function DirectoryData({ searchParams }: Pick<PageProps<"/directory">, "searchParams">) {
  await connection(); // read fresh data on every request, never at build time
  const user = await getCurrentUser();
  if (!user) return <AccessDenied message="You're not signed in." />;
  if (!hasPageAccess(user, "directory")) {
    return <AccessDenied message={`${user.email} doesn't have access to the Directory page.`} />;
  }

  const [accounts, counts] = await Promise.all([getDirectory(), getNavCounts(user)]);
  const uid = Number((await searchParams).uid); // /directory?uid=123 opens that account
  const initialUid = accounts.some((a) => a.uid === uid) ? uid : undefined;
  return (
    <DirectoryClient key={initialUid} accounts={accounts} counts={counts} user={user} initialUid={initialUid} />
  );
}
