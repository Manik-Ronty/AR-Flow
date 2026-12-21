import { NextResponse, type NextRequest } from "next/server";
import { PANES, canAccess, firstAllowedPane, resolvePane } from "./lib/panes";

// Answers 403 before a forbidden pane renders, and routes "/" (+ ?panel=<key>) to an allowed pane.
// Pages and every server function re-check access themselves (never trust this layer alone).

function forbidden(message: string) {
  const html = `<!doctype html><meta charset="utf-8"><title>403 · Access denied</title>
<body style="font-family:system-ui;display:grid;place-content:center;min-height:100vh;margin:0;text-align:center;color:#1a1a1a">
<p style="font-family:monospace;color:#b42318;margin:0">403</p><h1 style="margin:6px 0">Access denied</h1>
<p style="color:#57554f;margin:0">${message}</p></body>`;
  return new NextResponse(html, { status: 403, headers: { "content-type": "text/html; charset=utf-8" } });
}

export function proxy(request: NextRequest) {
  const email = process.env.APP_USER_EMAIL?.trim();
  const role = email ? process.env.APP_USER_ROLE?.trim() || "Viewer" : null;
  const { pathname, searchParams } = request.nextUrl;

  // "/" or a legacy alias route (e.g. /tickets) -> the requested pane if allowed, else the first allowed pane.
  const known = PANES.some((p) => p.route === pathname);
  if (!known) {
    const wanted = resolvePane(searchParams.get("panel")) ?? resolvePane(pathname);
    const dest = wanted && canAccess(role, wanted.key) ? wanted : firstAllowedPane(role);
    if (!dest) return forbidden(email ? "Your role has no pages assigned." : "You're not signed in.");
    return NextResponse.redirect(new URL(dest.route, request.url));
  }

  const pane = PANES.find((p) => p.route === pathname)!;
  if (!canAccess(role, pane.key)) {
    return forbidden(email ? `Your role doesn't include the ${pane.label} page.` : "You're not signed in.");
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/tickets",
    "/dashboard",
    "/ticket-console",
    "/email-tracker",
    "/approvals",
    "/queue",
    "/directory",
    "/mis",
    "/settings",
    "/mail-templates",
  ],
};
