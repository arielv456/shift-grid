// The member who offered a swap withdraws it while it is still live (open, or waiting for an admin).
// The other side, if any, is told; the shifts themselves never changed, so nothing else is written.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import { LIVE_SWAP_STATUSES, parseShift } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn } from '../lib/acting.ts';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { guardedTransaction, type Snaps } from '../lib/contention.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';
import { auditSwap, closeAs, swapIn, tellAbout, type Answering } from './outcome.ts';
import { loadSwap } from './parties.ts';

export type CancelSwapAnswer =
  { ok: true } | Failure<'NOT_FOUND' | 'SWAP_CLOSED' | 'BUSY' | Refusal>;

const cancelInput = z.object({ swapId: docId });

function cancelIn(
  transaction: Transaction,
  context: MemberContext,
  ref: DocumentReference,
  [swapSnap, shiftSnap]: Snaps,
): CancelSwapAnswer {
  const swap = swapIn(swapSnap, LIVE_SWAP_STATUSES);
  if ('ok' in swap) return swap;
  const other = swap.to?.memberId ?? swap.takenBy;
  const memberIds = other ? [context.memberId, other] : [context.memberId];
  const answering = { acting: actingIn(transaction, context), ref, swap, memberIds };
  writeCancel(answering, other, shiftSnap);
  return { ok: true };
}

function writeCancel(
  answering: Answering,
  other: string | null,
  shiftSnap: DocumentSnapshot | undefined,
): void {
  const { shiftId } = answering.swap.from;
  closeAs(answering, { status: 'cancelled', cancelReason: 'byMember' });
  if (other && shiftSnap?.exists === true) {
    tellAbout(answering, 'swap.cancelled', [other], {
      shiftId,
      shift: parseShift(shiftSnap.data()),
    });
  }
  auditSwap(answering, 'swap.cancel', { reason: 'byMember' }, shiftId);
}

export const cancelSwap = withMember('member', {
  input: cancelInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<CancelSwapAnswer> => {
    const loaded = await loadSwap(context, input.swapId);
    if (loaded?.swap.from.memberId !== context.memberId) return { ok: false, code: 'NOT_FOUND' };
    const { ref, swap } = loaded;
    const shiftPath = `orgs/${context.orgId}/periods/${swap.periodId}/shifts/${swap.from.shiftId}`;
    const refs = [ref, context.deps.db.doc(shiftPath)];
    return guardedTransaction(context, refs, (transaction, snaps) =>
      cancelIn(transaction, context, ref, snaps),
    );
  },
});
