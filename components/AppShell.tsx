"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import type { PaneKey } from "@/lib/panes";
import Sidebar, { usePref, type ShellUser } from "./Sidebar";
import { AppsIcon, ChatIcon } from "./icons";
import "./directory.css";

export type { ShellUser };

const initials = (name: string) =>
  name
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

/** App shell shared by all panes: sidebar + top bar + content. */
export default function AppShell({
  title,
  user,
  counts,
  children,
}: {
  title: string;
  user: ShellUser;
  counts: Partial<Record<PaneKey, number>>;
  children: ReactNode;
}) {
  const mini = usePref("af-sidebar-mini", "0") === "1";
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  return (
    <div className={`af-app${mini ? " is-collapsed" : ""}`}>
      <Sidebar user={user} counts={counts} onNotify={notify} />

      <div className="af-main">
        <header className="af-topbar">
          <h1 className="af-topbar-title">{title}</h1>
          <div className="af-topbar-actions">
            <span className="af-avatar af-avatar-ring" title={`${user.name} · ${user.email}`}>
              {initials(user.name)}
            </span>
            <span className="af-topbar-sep" />
            <button
              type="button"
              className="af-icon-btn"
              aria-label="Messages"
              onClick={() => notify("Messages aren't available yet.")}
            >
              <ChatIcon size={16} />
            </button>
            <button
              type="button"
              className="af-icon-btn"
              aria-label="Apps"
              onClick={() => notify("The app launcher isn't available yet.")}
            >
              <AppsIcon size={15} />
            </button>
          </div>
        </header>
        <div className="af-content">{children}</div>
      </div>

      {toast && (
        <div className="af-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
