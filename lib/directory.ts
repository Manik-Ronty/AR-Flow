import "server-only";
import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { db } from "./db";
import { requireDirectoryAccess } from "./auth";
import {
  CONTACT_STATUSES,
  matchCategory,
  type Category,
  type CategoryKey,
  type Tone,
} from "./categories";

/* ───────────────────────── Types ───────────────────────── */

export type { Category, CategoryKey, Tone };

export type Contact = {
  id: number;
  category: CategoryKey;
  tone: Tone;
  source: string;
  code: string;
  name: string;
  designation: string;
  email: string;
  phone: string;
  linkedin: string;
  telegram: string;
  twitter: string;
  statusOrg: string;
};

export type Account = {
  uid: number;
  account: string;
  domain: string;
  companyStatus: string;
  customerType: string;
  funded: boolean | null;
  contractLink: string;
  profileLink: string;
  platformLink: string;
  contacts: Contact[];
};

/** Editable contact fields (shared by new and existing contacts). */
export type ContactFields = {
  name?: string;
  designation?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  telegram?: string;
  twitter?: string;
  statusOrg?: string;
};

export type ContactInput = ContactFields & {
  category: CategoryKey | string;
  /** A sub label ("CS") or stored value ("CS - (CS and BD Sources)"). Ignored if the category has no subs. */
  source?: string;
};

export type ContactEdit = ContactFields & {
  id: number;
  /** Optional new Source_Poc: a sub label/value of the contact's category, or its current stored value. */
  source?: string;
};

export type AccountMeta = {
  account: string;
  domain?: string;
  companyStatus?: string;
  customerType?: string;
  funded?: boolean | null;
  contractLink?: string;
  profileLink?: string;
  platformLink?: string;
};

export type AccountInput = AccountMeta & { uid: number; contacts?: ContactInput[] };

/** Errors whose message is safe to show to the user. */
export class DirectoryError extends Error {}

/* ───────────────────────── Helpers ───────────────────────── */

const s = (v: unknown) => (v == null ? "" : String(v).trim());
const clip = (v: unknown, max = 255) => {
  const t = s(v);
  return t ? t.slice(0, max) : null;
};
const parseFunded = (v: unknown): boolean | null => {
  const t = s(v).toLowerCase();
  if (t === "true" || t === "1") return true;
  if (t === "false" || t === "0") return false;
  return null;
};
const fundedToDb = (v: boolean | null | undefined) => (v == null ? null : v ? "TRUE" : "FALSE");

function validUid(uid: unknown): number {
  const n = Number(uid);
  if (!Number.isSafeInteger(n) || n <= 0) throw new DirectoryError("UID must be a positive whole number.");
  return n;
}
function validId(id: unknown): number {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) throw new DirectoryError("Invalid contact id.");
  return n;
}
function validStatus(v: unknown): string | null {
  const t = s(v);
  if (!t) return null;
  const match = CONTACT_STATUSES.find((x) => x.toLowerCase() === t.toLowerCase());
  if (!match) throw new DirectoryError(`Unknown status "${t}".`);
  return match;
}

async function inTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

/* ───────────────────────── READ ───────────────────────── */

const ACCOUNT_COLS = `UID, Account_name, Domain, Company_Status, Customer_New_Existing, funding_status,
  Contract_Link, Company_Profile_Page, Platform_Link`;
const CONTACT_COLS = `id, UID, POC_category, Source_Poc, poc_code, Name, Designation, Email, Phone,
  Linked_in, Telegram, Twitter, Status_in_Org`;

function blankAccount(uid: number): Account {
  return {
    uid,
    account: "",
    domain: "",
    companyStatus: "",
    customerType: "",
    funded: null,
    contractLink: "",
    profileLink: "",
    platformLink: "",
    contacts: [],
  };
}

function buildAccounts(accountRows: RowDataPacket[], contactRows: RowDataPacket[]): Account[] {
  const byUid = new Map<string, Account>();

  for (const r of accountRows) {
    if (r.UID == null) continue;
    byUid.set(String(r.UID), {
      uid: Number(r.UID),
      account: s(r.Account_name),
      domain: s(r.Domain),
      companyStatus: s(r.Company_Status),
      customerType: s(r.Customer_New_Existing),
      funded: parseFunded(r.funding_status),
      contractLink: s(r.Contract_Link),
      profileLink: s(r.Company_Profile_Page),
      platformLink: s(r.Platform_Link),
      contacts: [],
    });
  }

  for (const r of contactRows) {
    const name = s(r.Name);
    const email = s(r.Email);
    const phone = s(r.Phone);
    if (!name && !email && !phone) continue;
    if (r.UID == null) continue;

    const key = String(r.UID);
    let acc = byUid.get(key);
    if (!acc) {
      acc = blankAccount(Number(r.UID));
      byUid.set(key, acc);
    }

    const cat = matchCategory(s(r.POC_category));
    acc.contacts.push({
      id: Number(r.id),
      category: cat.key,
      tone: cat.tone,
      source: s(r.Source_Poc),
      code: s(r.poc_code),
      name,
      designation: s(r.Designation),
      email,
      phone,
      linkedin: s(r.Linked_in),
      telegram: s(r.Telegram),
      twitter: s(r.Twitter),
      statusOrg: s(r.Status_in_Org),
    });
  }

  return Array.from(byUid.values()).sort((a, b) => a.uid - b.uid);
}

export async function getDirectory(): Promise<Account[]> {
  await requireDirectoryAccess();
  const [[accountRows], [contactRows]] = await Promise.all([
    db.query<RowDataPacket[]>(`SELECT ${ACCOUNT_COLS} FROM UID_Details`),
    db.query<RowDataPacket[]>(`SELECT ${CONTACT_COLS} FROM Contact_Details ORDER BY id`),
  ]);
  return buildAccounts(accountRows, contactRows);
}

export async function getAccount(uidInput: number): Promise<Account | null> {
  await requireDirectoryAccess();
  const uid = validUid(uidInput);
  const [[accountRows], [contactRows]] = await Promise.all([
    db.query<RowDataPacket[]>(`SELECT ${ACCOUNT_COLS} FROM UID_Details WHERE UID = ?`, [uid]),
    db.query<RowDataPacket[]>(`SELECT ${CONTACT_COLS} FROM Contact_Details WHERE UID = ? ORDER BY id`, [uid]),
  ]);
  return buildAccounts(accountRows, contactRows)[0] ?? null;
}

/* ───────────────────────── WRITE: internals (take a connection) ───────────────────────── */

type PreparedFields = {
  name: string | null;
  designation: string | null;
  email: string | null;
  phone: string | null;
  linkedin: string | null;
  telegram: string | null;
  twitter: string | null;
  statusOrg: string | null;
};

function prepareFields(c: ContactFields, label: string): PreparedFields {
  const p: PreparedFields = {
    name: clip(c.name),
    designation: clip(c.designation),
    email: clip(c.email),
    phone: clip(c.phone),
    linkedin: clip(c.linkedin, 500),
    telegram: clip(c.telegram),
    twitter: clip(c.twitter),
    statusOrg: validStatus(c.statusOrg),
  };
  if (!p.name && !p.email && !p.phone) {
    throw new DirectoryError(`${label}: give at least a name, email or phone.`);
  }
  return p;
}

type PreparedContact = PreparedFields & { category: Category; source: string | null };

function prepareContact(c: ContactInput, index: number): PreparedContact {
  const label = `New contact ${index + 1}`;
  const category = matchCategory(c.category);
  let source: string | null = null;
  if (category.subs.length && c.source) {
    const wanted = s(c.source);
    const sub = category.subs.find((x) => x.label === wanted || x.value === wanted);
    if (!sub) throw new DirectoryError(`${label}: unknown source "${wanted}" for ${category.label}.`);
    source = sub.value;
  }
  return { ...prepareFields(c, label), category, source };
}

async function assertAccountExists(conn: PoolConnection, uid: number) {
  const [rows] = await conn.query<RowDataPacket[]>("SELECT UID FROM UID_Details WHERE UID = ? LIMIT 1", [uid]);
  if (!rows.length) throw new DirectoryError(`No account with UID ${uid}.`);
}

/** Inserts contacts with the next poc_code per category prefix for this UID (B1, B2 / A1 …). */
async function insertContacts(conn: PoolConnection, uid: number, contacts: PreparedContact[], user: string) {
  if (!contacts.length) return;

  const [existing] = await conn.query<RowDataPacket[]>(
    "SELECT poc_code FROM Contact_Details WHERE UID = ? FOR UPDATE",
    [uid],
  );
  const max = new Map<string, number>();
  for (const r of existing) {
    const m = /^([A-Za-z])(\d+)$/.exec(s(r.poc_code));
    if (!m) continue;
    const prefix = m[1].toUpperCase();
    max.set(prefix, Math.max(max.get(prefix) ?? 0, Number(m[2])));
  }

  const rows = contacts.map((c) => {
    const n = (max.get(c.category.prefix) ?? 0) + 1;
    max.set(c.category.prefix, n);
    return [
      uid,
      c.category.stored,
      c.category.subs.length ? c.source : null,
      `${c.category.prefix}${n}`,
      c.name,
      c.designation,
      c.email,
      c.phone,
      c.linkedin,
      c.telegram,
      c.twitter,
      c.statusOrg,
      user,
    ];
  });

  const placeholders = rows.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())").join(", ");
  await conn.query<ResultSetHeader>(
    `INSERT INTO Contact_Details
       (UID, POC_category, Source_Poc, poc_code, Name, Designation, Email, Phone,
        Linked_in, Telegram, Twitter, Status_in_Org, User_Name, created_at)
     VALUES ${placeholders}`,
    rows.flat(),
  );
}

async function updateContactRows(conn: PoolConnection, uid: number, edits: ContactEdit[], user: string) {
  for (const [i, e] of edits.entries()) {
    const id = validId(e.id);
    const f = prepareFields(e, `Contact ${i + 1}`);
    const [rows] = await conn.query<RowDataPacket[]>(
      "SELECT POC_category, Source_Poc FROM Contact_Details WHERE id = ? AND UID = ? LIMIT 1",
      [id, uid],
    );
    if (!rows.length) throw new DirectoryError(`Contact #${id} was not found on UID ${uid}.`);

    // Source: keep the stored value unless a different, valid sub of the contact's category is given.
    let source: string | null = rows[0].Source_Poc ?? null;
    if (e.source !== undefined) {
      const wanted = s(e.source);
      const category = matchCategory(s(rows[0].POC_category));
      if (wanted !== s(rows[0].Source_Poc)) {
        if (!wanted) source = null;
        else {
          const sub = category.subs.find((x) => x.label === wanted || x.value === wanted);
          if (!sub) throw new DirectoryError(`Contact ${i + 1}: unknown source "${wanted}" for ${category.label}.`);
          source = sub.value;
        }
      }
    }

    await conn.query<ResultSetHeader>(
      `UPDATE Contact_Details
          SET Name = ?, Designation = ?, Email = ?, Phone = ?, Linked_in = ?, Telegram = ?, Twitter = ?,
              Status_in_Org = ?, Source_Poc = ?, User_Name = ?
        WHERE id = ? AND UID = ?`,
      [f.name, f.designation, f.email, f.phone, f.linkedin, f.telegram, f.twitter, f.statusOrg, source, user, id, uid],
    );
  }
}

async function updateMetaRow(conn: PoolConnection, uid: number, meta: AccountMeta, user: string) {
  const name = clip(meta.account);
  if (!name) throw new DirectoryError("Account name is required.");
  await conn.query<ResultSetHeader>(
    `UPDATE UID_Details
        SET Account_name = ?, Contract_Link = ?, Company_Profile_Page = ?, Platform_Link = ?,
            Company_Status = ?, Customer_New_Existing = ?, funding_status = ?, Domain = ?, User_Name = ?
      WHERE UID = ?`,
    [
      name,
      clip(meta.contractLink, 500),
      clip(meta.profileLink, 500),
      clip(meta.platformLink, 500),
      clip(meta.companyStatus, 100),
      clip(meta.customerType, 100),
      fundedToDb(meta.funded),
      clip(meta.domain),
      user,
      uid,
    ],
  );
}

/* ───────────────────────── WRITE: public API ───────────────────────── */

export async function addAccount(input: AccountInput): Promise<{ uid: number }> {
  const user = await requireDirectoryAccess();
  const uid = validUid(input.uid);
  const name = clip(input.account);
  if (!name) throw new DirectoryError("Account name is required.");
  const contacts = (input.contacts ?? []).map(prepareContact);

  try {
    // One transaction: if the contact insert fails, the new UID_Details row is rolled back too.
    await inTransaction(async (conn) => {
      await conn.query<ResultSetHeader>(
        `INSERT INTO UID_Details
           (UID, Account_name, Contract_Link, Company_Profile_Page, Platform_Link, Company_Status,
            Customer_New_Existing, Domain, funding_status, created_at, User_Name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`,
        [
          uid,
          name,
          clip(input.contractLink, 500),
          clip(input.profileLink, 500),
          clip(input.platformLink, 500),
          clip(input.companyStatus, 100),
          clip(input.customerType, 100),
          clip(input.domain),
          fundedToDb(input.funded),
          user.email,
        ],
      );
      await insertContacts(conn, uid, contacts, user.email);
    });
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      throw new DirectoryError("UID already exists — use Edit instead.");
    }
    throw err;
  }
  return { uid };
}

export async function addContacts(uidInput: number, contacts: ContactInput[]): Promise<{ added: number }> {
  const user = await requireDirectoryAccess();
  const uid = validUid(uidInput);
  if (!contacts.length) throw new DirectoryError("No contacts to add.");
  const prepared = contacts.map(prepareContact);

  await inTransaction(async (conn) => {
    await assertAccountExists(conn, uid);
    await insertContacts(conn, uid, prepared, user.email);
  });
  return { added: prepared.length };
}

/** Update existing contacts (fields + status) and insert new ones, in one transaction. */
export async function updateContacts(
  uidInput: number,
  changes: { edits: ContactEdit[]; added?: ContactInput[] },
): Promise<{ updated: number; added: number }> {
  const user = await requireDirectoryAccess();
  const uid = validUid(uidInput);
  const added = (changes.added ?? []).map(prepareContact);

  await inTransaction(async (conn) => {
    await assertAccountExists(conn, uid);
    await updateContactRows(conn, uid, changes.edits, user.email);
    await insertContacts(conn, uid, added, user.email);
  });
  return { updated: changes.edits.length, added: added.length };
}

export async function updateAccountMeta(uidInput: number, meta: AccountMeta): Promise<void> {
  const user = await requireDirectoryAccess();
  const uid = validUid(uidInput);
  await inTransaction(async (conn) => {
    await assertAccountExists(conn, uid);
    await updateMetaRow(conn, uid, meta, user.email);
  });
}

/** Account meta + contact edits + new contacts, all-or-nothing (used by the Edit POCs modal). */
export async function saveAccountEdits(
  uidInput: number,
  changes: { meta?: AccountMeta | null; edits: ContactEdit[]; added?: ContactInput[] },
): Promise<{ updated: number; added: number }> {
  const user = await requireDirectoryAccess();
  const uid = validUid(uidInput);
  const added = (changes.added ?? []).map(prepareContact);

  await inTransaction(async (conn) => {
    await assertAccountExists(conn, uid);
    if (changes.meta) await updateMetaRow(conn, uid, changes.meta, user.email);
    await updateContactRows(conn, uid, changes.edits, user.email);
    await insertContacts(conn, uid, added, user.email);
  });
  return { updated: changes.edits.length, added: added.length };
}

/** Sets `Status in Org.` (Status_in_Org) for one contact; returns the contact's UID. */
export async function setContactStatus(idInput: number, status: string): Promise<{ uid: number }> {
  const user = await requireDirectoryAccess();
  const id = validId(idInput);
  const value = validStatus(status);
  if (!value) throw new DirectoryError("Status is required.");
  const [rows] = await db.query<RowDataPacket[]>("SELECT UID FROM Contact_Details WHERE id = ? LIMIT 1", [id]);
  if (!rows.length) throw new DirectoryError(`Contact #${id} was not found.`);
  await db.query<ResultSetHeader>(
    "UPDATE Contact_Details SET Status_in_Org = ?, User_Name = ? WHERE id = ?",
    [value, user.email, id],
  );
  return { uid: Number(rows[0].UID) };
}
