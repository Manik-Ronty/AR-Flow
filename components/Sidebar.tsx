"use client";

import { usePathname } from "next/navigation";
import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { allowedPanes, type PaneKey } from "@/lib/panes";
import NavItem from "./NavItem";
import {
  BrandMark,
  ChartIcon,
  DashboardIcon,
  DatabaseIcon,
  LayersIcon,
  MailCheckIcon,
  MessageIcon,
  MoreIcon,
  PanelLeftIcon,
  ShieldCheckIcon,
  SlidersIcon,
  TicketIcon,
  UsersIcon,
} from "./icons";

const APP_VERSION = "v1.0.1.0";

const ICONS: Record<PaneKey, ReactNode> = {
  dashboard: <DashboardIcon />,
  "ticket-console": <TicketIcon />,
  "email-tracker": <MailCheckIcon />,
  approvals: <ShieldCheckIcon />,
  queue: <DatabaseIcon />,
  directory: <UsersIcon />,
  mis: <ChartIcon />,
  settings: <SlidersIcon />,
  "mail-templates": <LayersIcon />,
};

/* ───────── persisted UI prefs (localStorage, try/catch) ───────── */

const PREF_EVENT = "af-pref-change";

function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage blocked: keep in-memory only */
  }
  window.dispatchEvent(new Event(PREF_EVENT));
}
function subscribePref(cb: () => void) {
  window.addEventListener(PREF_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(PREF_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
export function usePref(key: string, fallback: string): string {
  return useSyncExternalStore(
    subscribePref,
    () => readPref(key) ?? fallback,
    () => fallback,
  );
}

/* ───────── Sidebar ───────── */

export type ShellUser = { name: string; email: string; role: string };
type Theme = "system" | "light" | "dark";

const initials = (name: string) =>
  name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

export default function Sidebar({
  user,
  counts,
  onNotify,
}: {
  user: ShellUser;
  counts: Partial<Record<PaneKey, number>>;
  onNotify: (message: string) => void;
}) {
  const pathname = usePathname();
  const mini = usePref("af-sidebar-mini", "0") === "1";
  const theme = usePref("af-theme", "system") as Theme;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Apply the saved theme to <html data-theme>; "system" follows prefers-color-scheme.
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const panes = allowedPanes(user.role);
  const groups = (["MODULES", "CONFIG"] as const)
    .map((g) => ({ name: g, items: panes.filter((p) => p.group === g) }))
    .filter((g) => g.items.length > 0); // hide a heading when all its items are hidden

  return (
    <aside className="af-side" aria-label="Main navigation">
      <div className="af-brand">
        <span className="af-brand-mark">
          <Image src="/logo.png" alt="ARFlow logo" width={36} height={36} />
        </span>
        <span className="af-brand-text">
          <span className="af-brand-name">ARFlow</span>
          <span className="af-brand-sub">BY TRACXN</span>
          <span className="af-brand-sub">{APP_VERSION}</span>
        </span>
        <button
          type="button"
          className="af-brand-toggle"
          onClick={() => writePref("af-sidebar-mini", mini ? "0" : "1")}
          aria-label={mini ? "Expand sidebar" : "Collapse sidebar"}
          aria-pressed={mini}
          title={mini ? "Expand sidebar" : "Collapse sidebar"}
        >
          <PanelLeftIcon size={16} />
        </button>
      </div>

      <nav className="af-nav">
        {groups.map((g) => (
          <div key={g.name}>
            <p className="af-nav-group">{g.name}</p>
            <ul>
              {g.items.map((p) => (
                <NavItem
                  key={p.key}
                  href={p.route}
                  label={p.label}
                  icon={ICONS[p.key]}
                  badge={counts[p.key]}
                  active={pathname === p.route || pathname.startsWith(`${p.route}/`)}
                  mini={mini}
                />
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="af-side-foot">
        <button
          type="button"
          className="af-feedback"
          title={mini ? "Share Feedback" : undefined}
          onClick={() => onNotify("Thanks! The feedback form isn't connected yet.")}
        >
          <MessageIcon size={16} />
          <span className="af-feedback-text">
            <span className="af-feedback-title">Share Feedback</span>
            <span className="af-feedback-sub">Spotted something off?</span>
          </span>
        </button>
        <div className="af-user" ref={menuRef}>
          <span className="af-avatar af-avatar-lg" title={mini ? `${user.name} · ${user.role}` : undefined}>
            {initials(user.name)}
          </span>
          <span className="af-user-text" title={user.email}>
            <span className="af-user-name">{user.name}</span>
            <span className="af-role">● {user.role.toUpperCase()}</span>
          </span>
          <button
            type="button"
            className="af-user-more"
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <MoreIcon size={16} />
          </button>
          {menuOpen && (
            <div className="af-user-menu" role="menu">
              <p className="af-user-menu-email">{user.email}</p>
              <p className="af-popover-title">Theme</p>
              {(["system", "light", "dark"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="menuitemradio"
                  aria-checked={theme === t}
                  className={`af-popover-item${theme === t ? " is-on" : ""}`}
                  onClick={() => {
                    writePref("af-theme", t);
                    setMenuOpen(false);
                  }}
                >
                  {t[0].toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
