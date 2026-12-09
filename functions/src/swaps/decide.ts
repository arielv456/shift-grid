// An admin decides a swap waiting for approval (`swapApproval: admin`, `giveawayBelowMin: admin`).
// Approval runs every check again on the current state, in one transaction over the swap, its shifts and
// the parties' states; a swap that fails them now is declined with the reason. A decline tells both
// sides. The approval itself is the admin's, so `needsAdmin` in the verdict is not asked again.
import type { DocumentReference, QuerySnapshot, Transaction } from 'firebase-admin/firestore';
import {
  checkExchange,
  checkGiveawayTake,
  type SwapDoc,
  type SwapGiver,
  type SwapVerdict,
} from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn } from '../lib/acting.ts';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { guardedTransaction, type Snaps } from '../lib/contention.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';
import { completeSwap, moveOf, relatedSwaps, type Move } from './apply.ts';
import { type SwapRefusal } from './guard.ts';
import { auditSwap, closeAs, swapIn, tellAbout, type Answering, type Closing } from './outcome.ts';
import {
  giverOf,
  holdsSide,
  loadSwap,
  loadSwappablePeriod,
  profilesOf,
  readParties,
  shiftReadOf,
  swapMemberIds,
  swapSettings,
  swapSides,
  type Party,
  type ShiftRead,
  type Side,
  type SwapSetup,
} from './parties.ts';
import { requiredByPost } from '../periods/posts.ts';

export type DecideSwapAnswer =
  | { ok: true; status: 'done' | 'declined' }
  | SwapRefusal
  | Failure<'NOT_FOUND' | 'SWAP_CLOSED' | 'SHIFT_CHANGED' | 'BUSY' | Refusal>;

const decideInput = z.object({ swapId: docId, approve: z.boolean() });
type DecideInput = z.infer<typeof decideInput>;

type Reply = DecideSwapAnswer;

type Decision = SwapSetup & {
  context: MemberContext;
  ref: DocumentReference;
  swap: SwapDoc;
  approve: boolean;
};

/** A closing the admin decides, with the reason the audit keeps. */
type Decided = Omit<Closing, 'decidedBy'> & { reason: string };
const SHIFT_CHANGED: Decided = {
  status: 'cancelled',
  cancelReason: 'shiftChanged',
  reason: 'shiftChanged',
};
const ADMIN_DECLINED: Decided = {
  status: 'declined',
  cancelReason: 'adminDeclined',
  reason: 'adminDeclined',
};

function receiverOf(swap: SwapDoc, giverId: string): string | null {
  if (swap.type === 'giveaway') return swap.takenBy;
  return giverId === swap.from.memberId ? (swap.to?.memberId ?? null) : swap.from.memberId;
}

async function loadDecision(context: MemberContext, input: DecideInput): Promise<Decision | null> {
  const loaded = await loadSwap(context, input.swapId);
  if (!loaded) return null;
  const at = await loadSwappablePeriod(context, loaded.swap.periodId);
  const profiles = await profilesOf(context, swapMemberIds(loaded.swap));
  return at && profiles ? { ...loaded, context, at, profiles, approve: input.approve } : null;
}

/** The decision inside its transaction, once the swap, its shifts and the parties are read. */
type Deciding = {
  answering: Answering;
  decision: Decision;
  sides: Side[];
  /** Each side's shift, in the order of `sides`; null when it is gone. */
  shifts: (ShiftRead | null)[];
  parties: Map<string, Party>;
  related: QuerySnapshot;
};

async function decide(transaction: Transaction, decision: Decision, snaps: Snaps): Promise<Reply> {
  const { context } = decision;
  const sides = swapSides(decision.swap);
  const assignmentIds = sides.map((side) => side.assignmentId);
  const related = await relatedSwaps(transaction, context, assignmentIds);
  const parties = await readParties(transaction, context, decision);
  const [swapSnap, ...shiftSnaps] = snaps;
  const swap = swapIn(swapSnap, ['pendingAdmin']);
  if ('ok' in swap) return swap;
  const memberIds = [...decision.profiles.keys()];
  const answering = { acting: actingIn(transaction, context), ref: decision.ref, swap, memberIds };
  const shifts = shiftSnaps.map(shiftReadOf);
  return judgeDecision({ answering, decision, sides, shifts, parties, related });
}

async function judgeDecision(deciding: Deciding): Promise<Reply> {
  const { sides, shifts } = deciding;
  if (!sides.every((side, index) => holdsSide(shifts[index]?.shift, side))) {
    closeDecided(deciding, SHIFT_CHANGED);
    return { ok: false, code: 'SHIFT_CHANGED' };
  }
  if (!deciding.decision.approve) {
    closeDecided(deciding, ADMIN_DECLINED);
    return { ok: true, status: 'declined' };
  }
  return approve(deciding);
}

async function approve(deciding: Deciding): Promise<Reply> {
  const verdict = await decisionVerdict(deciding);
  if (!verdict) return { ok: false, code: 'NOT_FOUND' };
  if (!verdict.ok) {
    closeDecided(deciding, { status: 'declined', cancelReason: null, reason: verdict.code });
    return verdict;
  }
  completeDecided(deciding);
  return { ok: true, status: 'done' };
}

/** Closes the swap as the admin's decision; both sides are told. */
function closeDecided({ answering, shifts }: Deciding, decided: Decided): void {
  const { reason, ...closing } = decided;
  const isDeclined = closing.status === 'declined';
  closeAs(answering, closing);
  const first = shifts[0];
  const shown = first && { shiftId: answering.swap.from.shiftId, shift: first.shift };
  const template = isDeclined ? 'swap.declined' : 'swap.cancelled';
  if (shown) tellAbout(answering, template, answering.memberIds, shown);
  auditSwap(answering, isDeclined ? 'swap.decline' : 'swap.cancel', { reason });
}

/** The swap's check on the current state; null when a side's party or shift is missing. */
async function decisionVerdict(deciding: Deciding): Promise<SwapVerdict | null> {
  const { answering, parties, decision } = deciding;
  const { context, now } = answering.acting;
  const [from, to] = await giversOf(deciding);
  const settings = swapSettings(context.org, decision.at.period);
  const { swap } = answering;
  if (!from) return null;
  if (swap.type === 'exchange') return to ? checkExchange({ from, to, settings, now }) : null;
  const taker = swap.takenBy ? parties.get(swap.takenBy) : undefined;
  return taker ? checkGiveawayTake({ from, taker, settings, now }) : null;
}

/** Each side as the swap checks read it, in the order of `sides`. */
async function giversOf({
  answering,
  sides,
  shifts,
  parties,
}: Deciding): Promise<(SwapGiver | null)[]> {
  const { context } = answering.acting;
  const postIds = shifts.flatMap((read) => (read ? [read.shift.postId] : []));
  const required = await requiredByPost(context.deps.db, context.orgId, postIds);
  return sides.map((side, index) => {
    const party = parties.get(side.memberId);
    const read = shifts[index];
    return party && read ? giverOf(party, read, required) : null;
  });
}

function completeDecided(deciding: Deciding): void {
  const { answering, decision, parties, related } = deciding;
  const moves = decidedMoves(deciding);
  const at = decision.at;
  completeSwap(answering, {
    at,
    moves,
    parties,
    related,
    isApprovedByAdmin: true,
    adminMemberIds: [],
  });
}

/** Each side's assignment, handed to the member who receives it. */
const decidedMoves = ({ answering, decision, sides, shifts }: Deciding): Move[] =>
  sides.flatMap((side, index) => {
    const read = shifts[index];
    const receiver = receiverOf(answering.swap, side.memberId);
    return read && receiver ? [moveOf(read, side, receiver, decision.profiles)] : [];
  });

export const decideSwap = withMember('admin', {
  input: decideInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<DecideSwapAnswer> => {
    const decision = await loadDecision(context, input);
    if (!decision) return { ok: false, code: 'NOT_FOUND' };
    const shifts = decision.at.periodRef.collection('shifts');
    const refs = [
      decision.ref,
      ...swapSides(decision.swap).map((side) => shifts.doc(side.shiftId)),
    ];
    return guardedTransaction(context, refs, (transaction, snaps) =>
      decide(transaction, decision, snaps),
    );
  },
});
