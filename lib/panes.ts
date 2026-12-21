// Pane registry + role rules. Pure module: used by proxy.ts, server pages and the client sidebar.

export type PaneKey =
  | "dashboard"
  | "ticket-console"
  | "email-tracker"
  | "approvals"
  | "queue"
  | "directory"
  | "mis"
  | "settings"
  | "mail-templates";

export type Pane = {
  key: PaneKey;
  label: string;
  route: string;
  group: "MODULES" | "CONFIG";
  /** Other names accepted in ?panel=<key> and as legacy routes. */
  aliases?: string[];
  /** Open to every signed-in user regardless of role. */
  open?: boolean;
};

export const PANES: readonly Pane[] = [
  { key: "dashboard", label: "Dashboard", route: "/dashboard", group: "MODULES" },
  { key: "ticket-console", label: "Ticket Console", route: "/ticket-console", group: "MODULES" },
  { key: "email-tracker", label: "Email Tracker", route: "/email-tracker", group: "MODULES" },
  { key: "approvals", label: "Approvals", route: "/approvals", group: "MODULES" },
  { key: "queue", label: "Queue", route: "/queue", group: "MODULES" },
  { key: "directory", label: "Directory", route: "/directory", group: "MODULES", aliases: ["tickets"] },
  { key: "mis", label: "MIS", route: "/mis", group: "MODULES", open: true },
  { key: "settings", label: "Settings", route: "/settings", group: "CONFIG" },
  { key: "mail-templates", label: "Mail Templates", route: "/mail-templates", group: "CONFIG" },
];

const ALL = PANES.map((p) => p.key);

/** Which panes each role may open (MIS is always allowed). Edit to match your roles. */
export const ROLE_PAGES: Record<string, readonly PaneKey[]> = {
  admin: ALL,
  collections: ["dashboard", "ticket-console", "email-tracker", "queue", "directory"],
  approver: ["dashboard", "approvals", "directory"],
  viewer: ["dashboard"],
};

export function canAccess(role: string | null | undefined, key: PaneKey): boolean {
  const pane = PANES.find((p) => p.key === key);
  if (!pane || !role) return false;
  if (pane.open) return true;
  return (ROLE_PAGES[role.trim().toLowerCase()] ?? []).includes(key);
}

export const allowedPanes = (role: string | null | undefined) => PANES.filter((p) => canAccess(role, p.key));
export const firstAllowedPane = (role: string | null | undefined) => allowedPanes(role)[0] ?? null;

/** Resolve a ?panel= value or a path segment (key, route name or alias) to a pane. */
export function resolvePane(name: string | null | undefined): Pane | null {
  const n = (name ?? "").trim().toLowerCase().replace(/^\//, "");
  if (!n) return null;
  return PANES.find((p) => p.key === n || p.route === `/${n}` || p.aliases?.includes(n)) ?? null;
}
