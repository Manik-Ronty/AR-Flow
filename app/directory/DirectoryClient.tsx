"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { CategoryKey } from "@/lib/categories";
import type { Account, Contact } from "@/lib/directory";
import type { PaneKey } from "@/lib/panes";
import { setContactStatusAction } from "./actions";
import AppShell, { type ShellUser } from "@/components/AppShell";
import AccountList from "@/components/AccountList";
import AccountDetail from "@/components/AccountDetail";
import EditPocsModal from "@/components/EditPocsModal";
import { accountTag, copyText, isLeft } from "@/components/directory-utils";

export const PAGE_SIZE = 30;
const LIST_MIN = 300;
const LIST_MAX = 560;
const LIST_DEFAULT = 360;

type ModalState =
  | { kind: "add" }
  | { kind: "edit"; uid: number; contactId?: number; addTo?: CategoryKey; openedAt: number };

const byUid = (a: Account, b: Account) => a.uid - b.uid;

/** Owns ALL Directory state: accounts, selection, search, tag filter, page, modals. */
export default function DirectoryClient({
  accounts: initialAccounts,
  counts,
  user,
  initialUid,
}: {
  accounts: Account[];
  counts: Partial<Record<PaneKey, number>>;
  user: ShellUser;
  initialUid?: number;
}) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [selectedUid, setSelectedUid] = useState<number | undefined>(initialUid);
  const [searchQuery, setSearchQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [page, setPage] = useState(
    () => Math.floor(Math.max(0, initialAccounts.findIndex((a) => a.uid === initialUid)) / PAGE_SIZE) + 1,
  );
  const [modal, setModal] = useState<ModalState | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [listWidth, setListWidth] = useState(LIST_DEFAULT);
  const [, startTransition] = useTransition();
  const detailBodyRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const revealUid = useRef<number | null>(null);

  /* ── derived: filter -> paginate -> select ── */
  const q = searchQuery.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      accounts.filter((a) => {
        if (tagFilter && accountTag(a)?.text !== tagFilter) return false;
        return !q || a.account.toLowerCase().includes(q) || String(a.uid).toLowerCase().includes(q);
      }),
    [accounts, q, tagFilter],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  // Default selection = first account of the filtered, current page.
  const selected = filtered.find((a) => a.uid === selectedUid) ?? pageItems[0];

  const tags = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of accounts) {
      const t = accountTag(a)?.text;
      if (t) m.set(t, (m.get(t) ?? 0) + 1);
    }
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [accounts]);

  const datalists = useMemo(() => {
    const uniq = (xs: string[]) => Array.from(new Set(xs.filter(Boolean))).sort();
    return {
      companyStatus: uniq(accounts.map((a) => a.companyStatus)),
      customerType: uniq(accounts.map((a) => a.customerType)),
    };
  }, [accounts]);

  // Scroll a newly added account's card into view once it's rendered.
  useEffect(() => {
    if (revealUid.current == null) return;
    listScrollRef.current
      ?.querySelector<HTMLElement>(`.af-card[data-uid="${revealUid.current}"]`)
      ?.scrollIntoView({ block: "nearest" });
    revealUid.current = null;
  });

  /* ── handlers ── */
  const selectAccount = (uid: number) => {
    if (uid !== selected?.uid) detailBodyRef.current?.scrollTo({ top: 0 });
    setSelectedUid(uid);
  };
  const changeQuery = (value: string) => {
    setSearchQuery(value);
    setPage(1);
  };
  const changeTag = (t: string | null) => {
    setTagFilter(t);
    setPage(1);
  };
  const changePage = (p: number) => {
    setPage(p);
    listScrollRef.current?.scrollTo({ top: 0 });
  };

  /** Replace one account in place (edits/status) without touching the rest of the list. */
  const replaceAccount = (acc: Account) =>
    setAccounts((list) => (list.some((a) => a.uid === acc.uid) ? list.map((a) => (a.uid === acc.uid ? acc : a)) : list));

  const onAdded = (acc: Account) => {
    const next = [...accounts.filter((a) => a.uid !== acc.uid), acc].sort(byUid);
    setAccounts(next);
    setSearchQuery("");
    setTagFilter(null);
    setPage(Math.floor(next.findIndex((a) => a.uid === acc.uid) / PAGE_SIZE) + 1); // the new account's page
    setSelectedUid(acc.uid);
    detailBodyRef.current?.scrollTo({ top: 0 });
    revealUid.current = acc.uid;
    setModal(null);
  };

  const handleCopy = useCallback(async (key: string, value: string) => {
    try {
      await copyText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1400);
    } catch {
      /* clipboard unavailable */
    }
  }, []);

  const toggleStatus = (c: Contact) => {
    const next = isLeft(c) ? "Active" : "Left the Org.";
    const who = c.name || c.email || c.code;
    if (!window.confirm(`Mark ${who} as ${next === "Active" ? "Active" : "Left the org"}?`)) return;
    setBusyId(c.id);
    startTransition(async () => {
      const res = await setContactStatusAction(c.id, next);
      setBusyId(null);
      if (res.ok) replaceAccount(res.account);
      else window.alert(res.error);
    });
  };

  /* ── draggable divider ── */
  const onResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = listWidth;
    const move = (ev: PointerEvent) => setListWidth(Math.min(LIST_MAX, Math.max(LIST_MIN, startW + ev.clientX - startX)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const onResizeKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 16;
    if (e.key === "ArrowLeft") setListWidth((w) => Math.max(LIST_MIN, w - step));
    else if (e.key === "ArrowRight") setListWidth((w) => Math.min(LIST_MAX, w + step));
    else return;
    e.preventDefault();
  };

  const editAccount = modal?.kind === "edit" ? accounts.find((a) => a.uid === modal.uid) : undefined;

  return (
    <AppShell title="Directory" user={user} counts={{ ...counts, directory: accounts.length }}>
      <div className="af-dir" style={{ "--list-w": `${listWidth}px` } as CSSProperties}>
        <AccountList
          filtered={filtered}
          pageItems={pageItems}
          page={safePage}
          totalPages={totalPages}
          pageSize={PAGE_SIZE}
          onPage={changePage}
          selectedUid={selected?.uid}
          onSelect={selectAccount}
          onAdd={() => setModal({ kind: "add" })}
          query={searchQuery}
          onQueryChange={changeQuery}
          tags={tags}
          tagFilter={tagFilter}
          onTagFilter={changeTag}
          scrollRef={listScrollRef}
        />

        <div
          className="af-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize account list"
          aria-valuemin={LIST_MIN}
          aria-valuemax={LIST_MAX}
          aria-valuenow={listWidth}
          tabIndex={0}
          onPointerDown={onResizeStart}
          onKeyDown={onResizeKey}
          onDoubleClick={() => setListWidth(LIST_DEFAULT)}
        >
          <span className="af-resizer-handle" />
        </div>

        {selected ? (
          <AccountDetail
            account={selected}
            bodyRef={detailBodyRef}
            copied={copied}
            onCopy={handleCopy}
            busyId={busyId}
            onToggleStatus={toggleStatus}
            onEdit={(opts) => setModal({ kind: "edit", uid: selected.uid, ...opts, openedAt: Date.now() })}
          />
        ) : (
          <section className="af-detail af-detail-none">
            <p>No matching accounts.</p>
          </section>
        )}
      </div>

      {modal?.kind === "add" && <EditPocsModal datalists={datalists} onClose={() => setModal(null)} onSaved={onAdded} />}
      {modal?.kind === "edit" && editAccount && (
        <EditPocsModal
          key={modal.openedAt}
          account={editAccount}
          focusContactId={modal.contactId}
          addToCategory={modal.addTo}
          datalists={datalists}
          onClose={() => setModal(null)}
          onSaved={(acc) => {
            replaceAccount(acc); // redraw only this account; detail scroll position is kept
            setModal(null);
          }}
        />
      )}
    </AppShell>
  );
}
