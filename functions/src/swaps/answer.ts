// B answers an exchange: a decline, or an accept that runs every check again on the state after the
// exchange, in one transaction over the swap, both shifts and both members' states. It completes the
// exchange, holds it for an admin (`swapApproval`, `giveawayBelowMin: admin`), or declines it with the
// reason; a shift that changed meanwhile cancels it.
import type { DocumentReference, QuerySnapshot, Transaction } from 'firebase-admin/firestore';
import type { SwapDoc } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn } from '../lib/acting.ts';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { guardedTransaction, type Snaps } from '../lib/contention.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { adminMemberIds, docId } from '../periods/core.ts';
import { completeSwap, moveOf, relatedSwaps } from './apply.ts';
import { exchangeVerdict, readExchange, type ExchangeRead } from './exchange.ts';
import { refusalFor, type SwapRefusal } from './guard.ts';
import { auditSwap, closeAs, holdForAdmin, swapIn, tellAbout, type Answering } from './outcome.ts';
import {
  holdsSide,
  loadSwap,
  loadSwappablePeriod,
  profilesOf,
  type Side,
  type SwapSetup,
} from './parties.ts';

export type AnswerExchangeAnswer =
  | { ok: true; status: 'done' | 'pendingAdmin' | 'declined' }
  | SwapRefusal
  | Failure<'NOT_FOUND' | 'SWAP_CLOSED' | 'SHIFT_CHANGED' | 'BUSY' | Refusal>;

type Reply = AnswerExchangeAnswer;

const answerInput = z.object({ swapId: docId, accept: z.boolean() });
type AnswerInput = z.infer<typeof answerInput>;

/** B's answer with everything read before the transaction. */
type Decision = SwapSetup & {
  context: MemberContext;
  ref: DocumentReference;
  swap: SwapDoc;
  from: Side;
  to: Side;
  admins: string[];
  accept: boolean;
};

/** The exchange B is answering, or null when it is not theirs to answer. */
async function loadDecision(context: MemberContext, input: AnswerInput): Promise<Decision | null> {
  const loaded = await loadSwap(context, input.swapId);
  const to = loaded?.swap.type === 'exchange' ? loaded.swap.to : null;
  if (!loaded || to?.memberId !== context.memberId) return null;
  const { from, periodId } = loaded.swap;
  const at = await loadSwappablePeriod(context, periodId);
  const profiles = await profilesOf(context, [from.memberId, to.memberId]);
  if (!at || !profiles) return null;
  const admins = await adminMemberIds(context.deps.db, context.orgId);
  return { ...loaded, context, from, to, at, profiles, admins, accept: input.accept };
}

/** The answer inside its transaction, once the swap, its shifts and the parties are read. */
type Answered = {
  answering: Answering;
  decision: Decision;
  read: ExchangeRead;
  related: QuerySnapshot;
};

async function answer(transaction: Transaction, decision: Decision, snaps: Snaps): Promise<Reply> {
  const { context, from, to } = decision;
  const related = await relatedSwaps(transaction, context, [from.assignmentId, to.assignmentId]);
  const read = await readExchange(transaction, context, decision, [from.shiftId, to.shiftId]);
  const swap = swapIn(snaps[0], ['open']);
  if ('ok' in swap) return swap;
  const memberIds = [from.memberId, to.memberId];
  const answering = { acting: actingIn(transaction, context), ref: decision.ref, swap, memberIds };
  if (!read || !bothHeld(read, decision)) return cancelChanged(answering, read);
  if (!decision.accept) return decline(answering, read, 'byMember');
  return judge({ answering, decision, read, related });
}

const bothHeld = (read: ExchangeRead, { from, to }: Decision): boolean =>
  holdsSide(read.from.shift, from) && holdsSide(read.to.shift, to);

/** A shift changed meanwhile: the exchange is cancelled and A told. */
function cancelChanged(answering: Answering, read: ExchangeRead | null): AnswerExchangeAnswer {
  const { from } = answering.swap;
  closeAs(answering, { status: 'cancelled', cancelReason: 'shiftChanged' });
  if (read) tellAbout(answering, 'swap.cancelled', [from.memberId], shownFrom(answering, read));
  auditSwap(answering, 'swap.cancel', { reason: 'shiftChanged' });
  return { ok: false, code: 'SHIFT_CHANGED' };
}

const shownFrom = ({ swap }: Answering, read: ExchangeRead) => ({
  shiftId: swap.from.shiftId,
  shift: read.from.shift,
});

/** B declines, or the checks do: A hears it, and the audit keeps the reason. */
function decline(
  answering: Answering,
  read: ExchangeRead,
  reason: string,
): { ok: true; status: 'declined' } {
  closeAs(answering, { status: 'declined', cancelReason: null });
  tellAbout(answering, 'swap.declined', [answering.swap.from.memberId], shownFrom(answering, read));
  auditSwap(answering, 'swap.decline', { reason });
  return { ok: true, status: 'declined' };
}

async function judge(answer: Answered): Promise<AnswerExchangeAnswer> {
  const { answering, decision, read } = answer;
  const memberIds: [string, string] = [decision.from.memberId, decision.to.memberId];
  const verdict = await exchangeVerdict(answering.acting, decision.at, read, memberIds);
  if (!verdict) return { ok: false, code: 'NOT_FOUND' };
  if (!verdict.ok) {
    // An exchange that fails its checks is declined with the reason; B hears A's side without
    // its rule, and the audit keeps it.
    decline(answering, read, verdict.code);
    return refusalFor(verdict, 'to');
  }
  if (verdict.needsAdmin) return holdAnswer(answer);
  completeExchange(answer);
  return { ok: true, status: 'done' };
}

function holdAnswer({ answering, decision, read }: Answered): AnswerExchangeAnswer {
  answering.acting.transaction.update(answering.ref, { status: 'pendingAdmin' });
  const shown = shownFrom(answering, read);
  holdForAdmin(answering, { requester: decision.from.memberId, admins: decision.admins, shown });
  auditSwap(answering, 'swap.pendingAdmin');
  return { ok: true, status: 'pendingAdmin' };
}

function completeExchange({ answering, decision, read, related }: Answered): void {
  const { from, to, profiles } = decision;
  const moves = [
    moveOf(read.from, from, to.memberId, profiles),
    moveOf(read.to, to, from.memberId, profiles),
  ];
  completeSwap(answering, {
    at: decision.at,
    moves,
    parties: read.parties,
    related,
    isApprovedByAdmin: false,
    adminMemberIds: decision.admins,
  });
}

/** B's answer: decline, or accept, which runs every check again on the state after the exchange. */
export const answerExchange = withMember('member', {
  input: answerInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<AnswerExchangeAnswer> => {
    const decision = await loadDecision(context, input);
    if (!decision) return { ok: false, code: 'NOT_FOUND' };
    return guardedTransaction(context, [decision.ref], (transaction, snaps) =>
      answer(transaction, decision, snaps),
    );
  },
});
