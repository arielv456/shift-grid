// A member cancels their own shift, also the "undo" after a pick. Allowed only
// inside an `open` or `rounds` stage and until `selfCancelCutoffHours` before the shift; otherwise the
// answer names the rule and the UI offers a swap, a giveaway or the admins. One transaction per
// cancel locks the shift and the member's state, like a pick; the period is never written.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  parsePeriod,
  parseShift,
  selfCancelBlock,
  type CancelBlock,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { guarded, recordedTransaction, type Snaps } from '../lib/contention.ts';
import { errorKind } from '../lib/error-kind.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { readStates, removeAssignments, type States } from '../periods/assignments.ts';
import { docId } from '../periods/core.ts';
import { settleMemberSwaps } from '../swaps/settle.ts';

export type CancelAnswer =
  | { ok: true }
  | ({ ok: false } & CancelBlock)
  | Failure<'NOT_FOUND' | 'NOT_MINE' | 'BUSY' | Refusal>;
type Reply = CancelAnswer;

const cancelInput = z.object({ periodId: docId, shiftId: docId });

/** Published statuses only: a draft answers like an unknown shift. */
const MEMBER_VISIBLE = ['scheduled', 'active', 'closed', 'archived'];

type Scope = { context: MemberContext; periodRef: DocumentReference };

/** The member's own assignment, with what removing it rewrites. */
type Own = Scope & { period: Period; shiftSnap: DocumentSnapshot; shift: ShiftDoc; states: States };

async function cancel(transaction: Transaction, scope: Scope, snaps: Snaps): Promise<Reply> {
  const states = await readStates(transaction, scope.periodRef, [scope.context.memberId]);
  const [periodSnap, shiftSnap] = snaps;
  if (!periodSnap?.exists || !shiftSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  if (!MEMBER_VISIBLE.includes(period.status)) return { ok: false, code: 'NOT_FOUND' };
  const shift = parseShift(shiftSnap.data());
  const assignment = shift.assignments.find((item) => item.memberId === scope.context.memberId);
  if (!assignment) return { ok: false, code: 'NOT_MINE' };
  const block = cancelBlock(scope.context, period, shift);
  if (block) return { ok: false, ...block };
  removeOwn(transaction, { ...scope, period, shiftSnap, shift, states }, assignment.id);
  return { ok: true };
}

const cancelBlock = (context: MemberContext, period: Period, shift: ShiftDoc): CancelBlock | null =>
  selfCancelBlock({
    period,
    timeZone: context.org.timezone,
    shiftStartsAt: shift.startsAt,
    // Publishing needs the cutoff set; 0 keeps the rule safe for a period made before that.
    cutoffHours: context.org.settings.selfCancelCutoffHours ?? 0,
    now: context.deps.now(),
  });

function removeOwn(transaction: Transaction, own: Own, assignmentId: string): void {
  removeAssignments(transaction, {
    context: own.context,
    periodRef: own.periodRef,
    period: own.period,
    shiftRef: own.shiftSnap.ref,
    shift: own.shift,
    rawAssignments: own.shiftSnap.get('assignments') as { id: string; memberId: string }[],
    assignmentIds: [assignmentId],
    states: own.states,
    // The member did it: nobody else is told; the place is free on the board at once.
    template: null,
    reason: 'self',
  });
}

/**
 * The open swaps of a shift the member just cancelled are cancelled at once, so the open-shifts board
 * never offers it. The cancel itself is done: a failure here is logged and the dispatcher settles them.
 */
async function settleOwnSwaps(context: MemberContext): Promise<void> {
  try {
    await settleMemberSwaps(context.deps.db, context.orgId, context.memberId, context.deps.now());
  } catch (error) {
    logger.error('cancelMyShift: settling swaps failed', {
      orgId: context.orgId,
      memberId: context.memberId,
      error: errorKind(error),
    });
  }
}

/** The cancel, then its own swaps once it has committed. */
async function cancelAndSettle(scope: Scope, shiftRef: DocumentReference): Promise<Reply> {
  const { context, periodRef } = scope;
  const answer = await recordedTransaction(context, [periodRef, shiftRef], (transaction, snaps) =>
    cancel(transaction, scope, snaps),
  );
  if (answer.ok) await settleOwnSwaps(context);
  return answer;
}

export const cancelMyShift = withMember('member', {
  input: cancelInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<CancelAnswer> => {
    const periodRef = context.deps.db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
    const shiftRef = periodRef.collection('shifts').doc(input.shiftId);
    // The same answers as a pick when Firestore gives up or the request ID raced itself.
    return guarded(context, () => cancelAndSettle({ context, periodRef }, shiftRef));
  },
});
