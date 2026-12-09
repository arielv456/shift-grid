// An exchange: A offers their shift for B's. Proposing runs the pre-check on both shifts and both
// members' states and writes the offer and both phones; B answers in `answer.ts`.
import type { Transaction } from 'firebase-admin/firestore';
import { checkExchange, swapExpiresAt, type SwapVerdict } from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs, notify, type Acting } from '../lib/acting.ts';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { guardedTransaction } from '../lib/contention.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { docId } from '../periods/core.ts';
import { refusalFor, type SwapRefusal } from './guard.ts';
import { swapParams } from './outcome.ts';
import {
  assignmentOf,
  contactsOf,
  giverOf,
  loadSwappablePeriod,
  profilesOf,
  readParties,
  shiftReadOf,
  swapSettings,
  type Party,
  type ShiftRead,
  type SwapAt,
  type SwapSetup,
} from './parties.ts';
import { requiredByPost } from '../periods/posts.ts';

export type ProposeAnswer =
  | { ok: true; swapId: string }
  | SwapRefusal
  | Failure<'NOT_FOUND' | 'NOT_MINE' | 'NOT_THEIRS' | 'BUSY' | Refusal>;

const proposeInput = z.object({
  periodId: docId,
  shiftId: docId,
  otherShiftId: docId,
  otherMemberId: docId,
});
type ProposeInput = z.infer<typeof proposeInput>;

/** A swap document's fields as written. */
type SwapFields = Record<string, unknown>;

export type ExchangeRead = { parties: Map<string, Party>; from: ShiftRead; to: ShiftRead };

/** Both shifts and both parties, read in the transaction; null when a shift is gone. */
export async function readExchange(
  transaction: Transaction,
  context: MemberContext,
  exchange: SwapSetup,
  shiftIds: [string, string],
): Promise<ExchangeRead | null> {
  const shifts = exchange.at.periodRef.collection('shifts');
  const snaps = await transaction.getAll(...shiftIds.map((id) => shifts.doc(id)));
  const parties = await readParties(transaction, context, exchange);
  const [from, to] = snaps.map(shiftReadOf);
  return from && to ? { parties, from, to } : null;
}

/** The exchange check on what the transaction read; null when either member is not a party. */
export async function exchangeVerdict(
  acting: Acting,
  at: SwapAt,
  read: ExchangeRead,
  memberIds: [string, string],
): Promise<SwapVerdict | null> {
  const { context, now } = acting;
  const [fromParty, toParty] = memberIds.map((memberId) => read.parties.get(memberId));
  if (!fromParty || !toParty) return null;
  const postIds = [read.from.shift.postId, read.to.shift.postId];
  const required = await requiredByPost(context.deps.db, context.orgId, postIds);
  const from = giverOf(fromParty, read.from, required);
  const to = giverOf(toParty, read.to, required);
  return checkExchange({ from, to, settings: swapSettings(context.org, at.period), now });
}

type Proposal = { context: MemberContext; input: ProposeInput; exchange: SwapSetup };

/** The offer: both shifts as read, and the two assignments it would swap. */
type Offer = { read: ExchangeRead; assignmentIds: [string, string] };

async function proposeIn(transaction: Transaction, proposal: Proposal): Promise<ProposeAnswer> {
  const { context, input, exchange } = proposal;
  const shiftIds: [string, string] = [input.shiftId, input.otherShiftId];
  const read = await readExchange(transaction, context, exchange, shiftIds);
  if (!read) return { ok: false, code: 'NOT_FOUND' };
  const mine = assignmentOf(read.from.shift, context.memberId);
  if (!mine) return { ok: false, code: 'NOT_MINE' };
  const theirs = assignmentOf(read.to.shift, input.otherMemberId);
  if (!theirs) return { ok: false, code: 'NOT_THEIRS' };
  const offer: Offer = { read, assignmentIds: [mine.id, theirs.id] };
  return judgeProposal(actingIn(transaction, context), proposal, offer);
}

async function judgeProposal(
  acting: Acting,
  proposal: Proposal,
  offer: Offer,
): Promise<ProposeAnswer> {
  const memberIds: [string, string] = [acting.context.memberId, proposal.input.otherMemberId];
  const verdict = await exchangeVerdict(acting, proposal.exchange.at, offer.read, memberIds);
  if (!verdict) return { ok: false, code: 'NOT_FOUND' };
  // The proposer is `from`; B's side reaches them without its rule.
  if (!verdict.ok) return refusalFor(verdict, 'from');
  return { ok: true, swapId: writeProposal(acting, proposal, offer) };
}

/** Writes the offer, both phones, B's notice and the audit entry; returns the new swap's ID. */
function writeProposal(acting: Acting, proposal: Proposal, offer: Offer): string {
  const { transaction, context } = acting;
  const { input, exchange } = proposal;
  const swapRef = context.deps.db.collection(`orgs/${context.orgId}/swaps`).doc();
  transaction.create(swapRef, offerOf(acting, input, offer));
  // Each side's phone, if entered, is visible to the other from the moment of the request.
  const contacts = contactsOf(exchange.profiles, context.memberId, input.otherMemberId);
  transaction.create(swapRef.collection('private').doc('contacts'), contacts);
  const params = swapParams(swapRef.id, input.periodId, input.otherShiftId, offer.read.to.shift);
  notify(acting, { template: 'swap.request', params, recipients: [input.otherMemberId] });
  auditPropose(acting, input, swapRef.id);
  return swapRef.id;
}

function offerOf(acting: Acting, input: ProposeInput, offer: Offer): SwapFields {
  const { context } = acting;
  const [mine, theirs] = offer.assignmentIds;
  const starts = [offer.read.from.shift.startsAt, offer.read.to.shift.startsAt];
  const expiresAt = swapExpiresAt(starts, context.org.settings.swapCutoffHours);
  return {
    ...newSwap(acting, input.periodId, expiresAt),
    type: 'exchange',
    from: { memberId: context.memberId, shiftId: input.shiftId, assignmentId: mine },
    to: { memberId: input.otherMemberId, shiftId: input.otherShiftId, assignmentId: theirs },
    assignmentIds: [mine, theirs],
  };
}

/** The fields every new swap starts with: open, undecided, and live until `expiresAt`. */
export const newSwap = (acting: Acting, periodId: string, expiresAt: number): SwapFields => ({
  v: 1,
  orgId: acting.context.orgId,
  periodId,
  takenBy: null,
  status: 'open',
  createdAt: new Date(acting.now),
  decidedAt: null,
  decidedBy: null,
  expiresAt: new Date(expiresAt),
  cancelReason: null,
});

function auditPropose(acting: Acting, input: ProposeInput, swapId: string): void {
  auditAs(acting, {
    action: 'swap.propose',
    periodId: input.periodId,
    memberIds: [acting.context.memberId, input.otherMemberId],
    params: { swapId, shiftIds: [input.shiftId, input.otherShiftId] },
  });
}

export const proposeExchange = withMember('member', {
  input: proposeInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<ProposeAnswer> => {
    const at = await loadSwappablePeriod(context, input.periodId);
    const profiles = await profilesOf(context, [context.memberId, input.otherMemberId]);
    if (!at || !profiles || input.otherMemberId === context.memberId) {
      return { ok: false, code: 'NOT_FOUND' };
    }
    const proposal = { context, input, exchange: { at, profiles } };
    return guardedTransaction(context, [], (transaction) => proposeIn(transaction, proposal));
  },
});
