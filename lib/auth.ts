import "server-only";
import { canAccess, type PaneKey } from "./panes";

/**
 * Placeholder sign-in until real authentication exists. The "signed-in" user comes from .env.local:
 *   APP_USER_EMAIL – who is using the app (recorded in the User_Name column on every write)
 *   APP_USER_NAME  – display name (optional)
 *   APP_USER_ROLE  – role; its allowed panes are defined in lib/panes.ts (ROLE_PAGES)
 * Replace getCurrentUser() with a real session lookup later; every caller stays the same.
 * proxy.ts reads the same variables to answer 403 before a forbidden route renders.
 */

export type SessionUser = { email: string; name: string; role: string };

export class AccessDeniedError extends Error {
  readonly status = 403;
  constructor(page: string) {
    super(`You don't have access to the ${page} page.`);
  }
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  const email = process.env.APP_USER_EMAIL?.trim().toLowerCase();
  if (!email) return null;
  return {
    email,
    name: process.env.APP_USER_NAME?.trim() || email.split("@")[0],
    role: process.env.APP_USER_ROLE?.trim() || "Viewer",
  };
}

export function hasPageAccess(user: SessionUser, key: PaneKey): boolean {
  return canAccess(user.role, key);
}

/** Guard for every server function and route. Throws AccessDeniedError (403) otherwise. */
export async function requirePageAccess(key: PaneKey): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user || !hasPageAccess(user, key)) throw new AccessDeniedError(key);
  return user;
}

export const requireDirectoryAccess = () => requirePageAccess("directory");
export const requireEmailTrackerAccess = () => requirePageAccess("email-tracker");
