"use client";

import { useEffect, useRef, type ReactNode } from "react";

export default function Modal({
  title,
  subtitle,
  wide,
  onClose,
  children,
  autoFocus = true,
}: {
  title: string;
  subtitle?: ReactNode;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
  autoFocus?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (autoFocus) ref.current?.querySelector<HTMLElement>("input:not([readonly]), select")?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [autoFocus]);

  return (
    <div className="af-modal-backdrop" onMouseDown={onClose}>
      <div
        ref={ref}
        className={`af-modal${wide ? " af-modal-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="af-modal-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="af-modal-head">
          <h2 id="af-modal-title">{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}
