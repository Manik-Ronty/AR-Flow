import type { ReactNode } from "react";

type P = { size?: number; className?: string };

const S = ({ size = 16, className, children }: P & { children: ReactNode }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    {children}
  </svg>
);

export const DashboardIcon = (p: P) => (
  <S {...p}>
    <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
  </S>
);
export const TicketIcon = (p: P) => (
  <S {...p}>
    <rect x="5" y="3" width="14" height="18" rx="2" />
    <path d="M9 3v2h6V3M9 10h6M9 14h6M9 18h3" />
  </S>
);
export const MailCheckIcon = (p: P) => (
  <S {...p}>
    <path d="M21 12V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h7" />
    <path d="m3 7 9 6 9-6M15 19l2 2 4-4" />
  </S>
);
export const ShieldCheckIcon = (p: P) => (
  <S {...p}>
    <path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5 7.5-9.5V6z" />
    <path d="m9 12 2 2 4-4" />
  </S>
);
export const DatabaseIcon = (p: P) => (
  <S {...p}>
    <ellipse cx="12" cy="5.5" rx="7" ry="2.5" />
    <path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" />
  </S>
);
export const UsersIcon = (p: P) => (
  <S {...p}>
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
  </S>
);
export const ChartIcon = (p: P) => (
  <S {...p}>
    <path d="M4 4v16h16M8 16v-4M12 16V8M16 16v-6" />
  </S>
);
export const SlidersIcon = (p: P) => (
  <S {...p}>
    <circle cx="8" cy="7" r="2.5" />
    <circle cx="16" cy="17" r="2.5" />
    <path d="M10.5 7H20M4 7h1.5M4 17h9.5M18.5 17H20" />
  </S>
);
export const LayersIcon = (p: P) => (
  <S {...p}>
    <path d="m12 3 9 5-9 5-9-5z" />
    <path d="m3 13 9 5 9-5M3 17.5l9 5 9-5" />
  </S>
);
export const MessageIcon = (p: P) => (
  <S {...p}>
    <rect x="3" y="4" width="18" height="14" rx="2.5" />
    <path d="M8 21l3-3M8 9h8M8 13h5" />
  </S>
);
export const ChatIcon = (p: P) => (
  <S {...p}>
    <path d="M4 5h16v11H9l-5 4z" />
    <path d="M8 9h8M8 12.5h5" />
  </S>
);
export const AppsIcon = (p: P) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {[5, 12, 19].flatMap((y) => [5, 12, 19].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.7" />))}
  </svg>
);
export const MoreIcon = (p: P) => (
  <svg width={p.size ?? 16} height={p.size ?? 16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="5" r="1.7" />
    <circle cx="12" cy="12" r="1.7" />
    <circle cx="12" cy="19" r="1.7" />
  </svg>
);
export const PanelLeftIcon = (p: P) => (
  <S {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M9 4v16" />
  </S>
);
export const UserIcon = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </S>
);
export const PersonIcon = (p: P) => (
  <svg width={p.size ?? 12} height={p.size ?? 12} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="7.5" r="4.5" />
    <path d="M3.5 21a8.5 8.5 0 0 1 17 0z" />
  </svg>
);
export const SearchIcon = (p: P) => (
  <S {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </S>
);
export const FilterIcon = (p: P) => (
  <S {...p}>
    <path d="M4 5h16l-6 7.5V19l-4 1.5v-8z" />
  </S>
);
export const ContractIcon = (p: P) => (
  <S {...p}>
    <rect x="5" y="3" width="14" height="18" rx="1.5" />
    <path d="M9 7h6M9 11h6M9 15h2M14 15h1M9 21v-3h6v3" />
  </S>
);
export const ProfileIcon = (p: P) => (
  <S {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <circle cx="9" cy="11" r="2.2" />
    <path d="M5.8 16a3.4 3.4 0 0 1 6.4 0M14 10h4M14 13.5h3" />
  </S>
);
export const ExternalIcon = (p: P) => (
  <S {...p}>
    <path d="M14 4h6v6M20 4 10 14" />
    <path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
  </S>
);
export const PencilIcon = (p: P) => (
  <S {...p}>
    <path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </S>
);
export const CopyIcon = (p: P) => (
  <S {...p}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </S>
);
export const CheckIcon = (p: P) => (
  <S {...p}>
    <path d="M20 6 9 17l-5-5" />
  </S>
);
export const ChevronLeft = (p: P) => (
  <S {...p}>
    <path d="m15 6-6 6 6 6" />
  </S>
);
export const ChevronRight = (p: P) => (
  <S {...p}>
    <path d="m9 6 6 6-6 6" />
  </S>
);
export const ChevronsLeft = (p: P) => (
  <S {...p}>
    <path d="m12 6-6 6 6 6M18 6l-6 6 6 6" />
  </S>
);
export const ChevronsRight = (p: P) => (
  <S {...p}>
    <path d="m6 6 6 6-6 6M12 6l6 6-6 6" />
  </S>
);
export const LinkedInIcon = (p: P) => (
  <svg width={p.size ?? 14} height={p.size ?? 14} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.75h4V21H3zM9.5 9.75h3.8v1.6h.06c.53-1 1.83-2.05 3.77-2.05 4.03 0 4.77 2.6 4.77 6V21h-4v-5c0-1.2-.02-2.73-1.66-2.73-1.67 0-1.93 1.3-1.93 2.64V21h-4z" />
  </svg>
);
export const TelegramIcon = (p: P) => (
  <svg width={p.size ?? 14} height={p.size ?? 14} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M21.4 3.6 2.9 10.7c-1.26.5-1.25 1.2-.23 1.52l4.75 1.48 1.83 5.6c.22.61.11.85.76.85.5 0 .72-.23 1-.5l2.3-2.23 4.77 3.53c.88.48 1.51.23 1.73-.82l3.13-14.75c.32-1.29-.49-1.87-1.24-1.48zM8.2 13.4l9.9-6.25c.5-.3.95-.14.58.19l-8.48 7.65-.33 3.52z" />
  </svg>
);
export const TwitterIcon = (p: P) => (
  <svg width={p.size ?? 13} height={p.size ?? 13} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.77zm-1.08 16.2h1.7L7.4 4.73H5.58z" />
  </svg>
);
export const BrandMark = ({ size = 38 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <rect width="40" height="40" rx="9" fill="currentColor" />
    <path d="M11 11h18v5H16.5v3.5H26v5h-9.5V29H11z" fill="#fff" />
    <circle cx="28.5" cy="28" r="2.6" fill="#fff" />
  </svg>
);
