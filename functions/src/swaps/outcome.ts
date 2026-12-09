// What cancelling, answering, deciding and taking a swap share inside their transaction: taking it out of
// the live statuses, holding it for an admin, and the notices and audit entries each step leaves.
import type { DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import {
  parseSwap,
  type AuditAction,
  type OutboxTemplate,
  type ShiftDoc,
  type SwapDoc,
} from '@shift-grid/rules';
import { auditAs, notify, type Acting } from '../lib/acting.ts';
import type { Failure } from '../lib/callable.ts';
import { shiftParams, type ShiftParams } from '../lib/outbox.ts';

/** One swap being acted on in its transaction; the audit entries name `memberIds`. */
export type Answering = {
  acting: Acting;
  ref: DocumentReference;
  swap: SwapDoc;
  memberIds: string[];
};

/** How a swap leaves the live statuses; `decidedBy` is null when no one decided (the system). */
export type Closing = {
  status: 'declined' | 'cancelled' | 'expired';
  cancelReason: string | null;
  decidedBy: string | null;
};

/** The update that takes a swap out of the live statuses. */
export const closed = (closing: Closing, now: number): Record<string, unknown> => ({
  ...closing,
  decidedAt: new Date(now),
});

export const swapClosed = (swap: SwapDoc): Failure<'SWAP_CLOSED'> => ({
  ok: false,
  code: 'SWAP_CLOSED',
  params: { status: swap.status },
});

/** The swap as the transaction read it, while it is in one of `statuses`; otherwise the answer. */
export function swapIn(
  snap: DocumentSnapshot | undefined,
  statuses: readonly SwapDoc['status'][],
): SwapDoc | Failure<'NOT_FOUND' | 'SWAP_CLOSED'> {
  if (snap?.exists !== true) return { ok: false, code: 'NOT_FOUND' };
  const swap = parseSwap(snap.data());
  return statuses.includes(swap.status) ? swap : swapClosed(swap);
}

/** What a swap notice names: the swap and one of its shifts. */
export const swapParams = (
  swapId: string,
  periodId: string,
  shiftId: string,
  shift: ShiftDoc,
): ShiftParams & { swapId: string } => ({
  swapId,
  ...shiftParams(periodId, shiftId, shift),
});

/** The caller closes the swap: a decline, or a cancel with its reason. */
export function closeAs(answering: Answering, closing: Omit<Closing, 'decidedBy'>): void {
  const { acting, ref } = answering;
  const decidedBy = acting.context.caller.uid;
  acting.transaction.update(ref, closed({ ...closing, decidedBy }, acting.now));
}

/** A notice about the swap that names one of its shifts. */
export function tellAbout(
  answering: Answering,
  template: OutboxTemplate,
  recipients: string[],
  shown: { shiftId: string; shift: ShiftDoc },
): void {
  const { acting, ref, swap } = answering;
  const params = swapParams(ref.id, swap.periodId, shown.shiftId, shown.shift);
  notify(acting, { template, params, recipients });
}

/** The audit entry for a step of the swap. */
export function auditSwap(
  answering: Answering,
  action: AuditAction,
  params: Record<string, string> = {},
  shiftId?: string,
): void {
  const { acting, ref, swap, memberIds } = answering;
  auditAs(acting, {
    action,
    periodId: swap.periodId,
    shiftId,
    memberIds,
    params: { swapId: ref.id, ...params },
  });
}

/** The swap waits for an admin: the requester and the admins are told. */
export function holdForAdmin(
  answering: Answering,
  hold: { requester: string; admins: string[]; shown: { shiftId: string; shift: ShiftDoc } },
): void {
  tellAbout(answering, 'swap.waitingForAdmin', [hold.requester], hold.shown);
  tellAbout(answering, 'admin.swapPending', hold.admins, hold.shown);
}
