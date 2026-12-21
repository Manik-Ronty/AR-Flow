"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export default function NavItem({
  href,
  label,
  icon,
  badge,
  active,
  mini,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  badge?: number;
  active: boolean;
  mini: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`af-nav-item${active ? " is-active" : ""}`}
        title={mini ? label : undefined}
      >
        <span className="af-nav-icon">{icon}</span>
        <span className="af-nav-label">{label}</span>
        {badge != null && badge > 0 && (
          <span className="af-badge" aria-label={`${badge} items`}>
            {badge > 999 ? "999+" : badge}
          </span>
        )}
      </Link>
    </li>
  );
}
