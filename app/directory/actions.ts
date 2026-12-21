"use server";

import { AccessDeniedError } from "@/lib/auth";
import {
  addAccount,
  addContacts,
  DirectoryError,
  getAccount,
  saveAccountEdits,
  setContactStatus,
  updateAccountMeta,
  updateContacts,
  type Account,
  type AccountInput,
  type AccountMeta,
  type ContactEdit,
  type ContactInput,
} from "@/lib/directory";

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * Every action re-checks access inside lib/directory (requireDirectoryAccess) and returns the
 * freshly read account (getAccount) so the client redraws just that account in place.
 * No revalidatePath: in a Server Action it re-renders the open page and re-sends all accounts.
 * /directory reads the DB on every request (connection()), so a reload is always fresh.
 */
async function run(fn: () => Promise<number>): Promise<ActionResult<{ account: Account }>> {
  try {
    const uid = await fn();
    const account = await getAccount(uid);
    if (!account) return { ok: false, error: `Account ${uid} could not be reloaded.` };
    return { ok: true, account };
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, error: `${err.message} (403)` };
    if (err instanceof DirectoryError) return { ok: false, error: err.message };
    console.error("[directory action]", err);
    return { ok: false, error: "Could not save to the database. Please try again." };
  }
}

export async function addAccountAction(input: AccountInput) {
  return run(async () => (await addAccount(input)).uid);
}

export async function addContactsAction(uid: number, contacts: ContactInput[]) {
  return run(async () => {
    await addContacts(uid, contacts);
    return uid;
  });
}

export async function updateContactsAction(uid: number, changes: { edits: ContactEdit[]; added?: ContactInput[] }) {
  return run(async () => {
    await updateContacts(uid, changes);
    return uid;
  });
}

export async function updateAccountMetaAction(uid: number, meta: AccountMeta) {
  return run(async () => {
    await updateAccountMeta(uid, meta);
    return uid;
  });
}

/** Edit POCs modal: account meta + contact edits + new contacts in one transaction. */
export async function saveAccountEditsAction(
  uid: number,
  changes: { meta?: AccountMeta | null; edits: ContactEdit[]; added?: ContactInput[] },
) {
  return run(async () => {
    await saveAccountEdits(uid, changes);
    return uid;
  });
}

export async function setContactStatusAction(id: number, status: string) {
  return run(async () => (await setContactStatus(id, status)).uid);
}
