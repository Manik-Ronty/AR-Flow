"use server";

import { AccessDeniedError } from "@/lib/auth";
import {
  addComment,
  cancelScheduledMail,
  clearSnooze,
  getComments,
  getMailPopupInfo,
  getPocNextActions,
  getTrackerRow,
  previewMail,
  saveMailDraft,
  savePreviewBody,
  sendInitialMail,
  setFinalStatus,
  setReplyStatus,
  setSnooze,
  startFollowUp,
  stopFollowUp,
  TrackerError,
  updatePocAction,
  type MailDraft,
  type MailPopupInfo,
  type MailPreview,
  type PocAction,
  type PocActionEdit,
  type TrackerComment,
  type TrackerRow,
} from "@/lib/email-tracker";

export type TrackerResult<T> = ({ ok: true } & T) | { ok: false; error: string };

/** Access is re-checked inside lib/email-tracker for every call. */
async function guard<T>(fn: () => Promise<T>): Promise<TrackerResult<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, error: `${err.message} (403)` };
    if (err instanceof TrackerError) return { ok: false, error: err.message };
    console.error("[email-tracker action]", err);
    return { ok: false, error: "The database did not respond. Please try again." };
  }
}

/** Runs a write, then returns the freshly read row so the client patches just that row. */
function run(id: number, write: () => Promise<void>): Promise<TrackerResult<{ row: TrackerRow }>> {
  return guard(async () => {
    await write();
    const row = await getTrackerRow(id);
    if (!row) throw new TrackerError("This invoice could not be reloaded.");
    return { row };
  });
}

export async function setFinalStatusAction(id: number, status: string) {
  return run(id, () => setFinalStatus(id, status));
}

export async function setReplyStatusAction(id: number, status: string) {
  return run(id, () => setReplyStatus(id, status));
}

export async function startFollowUpAction(id: number) {
  return run(id, () => startFollowUp(id));
}

export async function stopFollowUpAction(id: number) {
  return run(id, () => stopFollowUp(id));
}

export async function cancelScheduledMailAction(id: number) {
  return run(id, () => cancelScheduledMail(id));
}

export async function setSnoozeAction(id: number, date: string, comment: string, followUp?: boolean) {
  return run(id, () => setSnooze(id, date, comment, followUp));
}

export async function clearSnoozeAction(id: number) {
  return run(id, () => clearSnooze(id));
}

export async function saveMailDraftAction(id: number, draft: MailDraft) {
  return run(id, () => saveMailDraft(id, draft));
}

export async function savePreviewBodyAction(id: number, html: string) {
  return run(id, () => savePreviewBody(id, html));
}

/** pendingWindow = the sending hours the mail now waits for, null when it was sent. */
export async function sendInitialMailAction(
  id: number,
): Promise<TrackerResult<{ row: TrackerRow; pendingWindow: string | null }>> {
  let pendingWindow: string | null = null;
  const res = await run(id, async () => {
    ({ pendingWindow } = await sendInitialMail(id));
  });
  return res.ok ? { ...res, pendingWindow } : res;
}

export async function loadMailPopupAction(id: number): Promise<TrackerResult<{ info: MailPopupInfo }>> {
  return guard(async () => ({ info: await getMailPopupInfo(id) }));
}

export async function previewMailAction(id: number, draft: MailDraft): Promise<TrackerResult<{ preview: MailPreview }>> {
  return guard(async () => ({ preview: await previewMail(id, draft) }));
}

/** Activity and POC contacts of one invoice, loaded when it opens. */
export async function loadInvoicePanelsAction(
  invoiceNumber: string,
): Promise<TrackerResult<{ comments: TrackerComment[]; pocActions: PocAction[] }>> {
  return guard(async () => {
    const [comments, pocActions] = await Promise.all([
      getComments(invoiceNumber),
      getPocNextActions(invoiceNumber),
    ]);
    return { comments, pocActions };
  });
}

export async function addCommentAction(
  invoiceNumber: string,
  text: string,
): Promise<TrackerResult<{ comments: TrackerComment[] }>> {
  return guard(async () => {
    await addComment(invoiceNumber, text);
    return { comments: await getComments(invoiceNumber) };
  });
}

/** Also returns the invoice row, because its "Next action" depends on these contacts. */
export async function updatePocActionAction(
  trackerId: number,
  pocId: number,
  edit: PocActionEdit,
): Promise<TrackerResult<{ row: TrackerRow }>> {
  return run(trackerId, async () => {
    await updatePocAction(pocId, edit);
  });
}
