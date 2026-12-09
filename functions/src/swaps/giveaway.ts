// A giveaway: A posts a shift to "open shifts"; anyone active may take it, with the same check
// as a pick (checks 1 and 7 aside) and A's minimums checked again (`giveawayBelowMin`). Until it is
// taken (and approved, when needed) A stays responsible for the shift.
import type {
  DocumentReference,
  QueryDocumentSnapshot,
  QuerySnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import {
  LIVE_SWAP_STATUSES,
  checkGiveawayPost,
  checkGiveawayTake,
  parseSwap,
  swapExpiresAt,
  type SwapDoc,
  type SwapVerdict,
} from '@shift-grid/rules';
import { z } from 'zod';
import { actingIn, auditAs, type Acting } from '../lib/acting.ts';
import { withMember, type Failure, type MemberContext, type Refusal } from '../lib/callable.ts';
import { guardedTransaction, type Snaps } from '../lib/contention.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { adminMemberIds, docId } from '../periods/core.ts';
import { completeSwap, moveOf, relatedSwaps } from './apply.ts';
import { newSwap } from './exchange.ts';
import { refusalFor, type SwapRefusal } from './guard.ts';
import { auditSwap, closed, holdForAdmin, swapIn, type Answering } from './outcome.ts';
import {
  assignmentOf,
  contactsOf,
  giverOf,
  holdsSide,
  loadSwap,
  loadSwappablePeriod,
  profilesOf,
  readParties,
  shiftReadOf,
  swapSettings,
  type Party,
  type ShiftRead,
  type SwapSetup,
} from './parties.ts';
import { requiredByPost } from '../periods/posts.ts';

export type PostAnswer =
  | { ok: true; swapId: string }
  | SwapRefusal
  | Failure<'NOT_FOUND' | 'NOT_MINE' | 'ALREADY_OFFERED' | 'BUSY' | Refusal>;
export type TakeAnswer =
  | { ok: true; status: 'done' | 'pendingAdmin' }
  | SwapRefusal
  | Failure<'NOT_FOUND' | 'SWAP_CLOSED' | 'SHIFT_CHANGED' | 'BUSY' | Refusal>;

const postInput = z.object({ periodId: docId, shiftId: docId });
type PostInput = z.infer<typeof postInput>;
const takeInput = z.object({ swapId: docId });

/** A giveaway being posted, with what was read before the transaction. */
type Posting = SwapSetup & { context: MemberContext; input: PostInput };

/** The giver, their shift and their assignment on it. */
type Own = { me: Party; read: ShiftRead; assignmentId: string };

const isLiveGiveaway = (doc: QueryDocumentSnapshot): boolean => {
  const offer = parseSwap(doc.data());
  return offer.type === 'giveaway' && LIVE_SWAP_STATUSES.includes(offer.status);
};

/** The caller's assignment on the shift, and whether a live giveaway already offers it. */
async function ownOffer(
  transaction: Transaction,
  context: MemberContext,
  read: ShiftRead | null,
): Promise<{ assignmentId: string; isOffered: boolean } | null> {
  const mine = read ? assignmentOf(read.shift, context.memberId) : null;
  if (!mine) return null;
  const offers = await relatedSwaps(transaction, context, [mine.id]);
  return { assignmentId: mine.id, isOffered: offers.docs.some(isLiveGiveaway) };
}

async function postIn(
  transaction: Transaction,
  posting: Posting,
  snaps: Snaps,
): Promise<PostAnswer> {
  const parties = await readParties(transaction, posting.context, posting);
  const read = shiftReadOf(snaps[0]);
  const own = await ownOffer(transaction, posting.context, read);
  const me = parties.get(posting.context.memberId);
  if (!read || !me) return { ok: false, code: 'NOT_FOUND' };
  if (!own) return { ok: false, code: 'NOT_MINE' };
  if (own.isOffered) return { ok: false, code: 'ALREADY_OFFERED' };
  const acting = actingIn(transaction, posting.context);
  return judgePost(acting, posting, { me, read, assignmentId: own.assignmentId });
}

async function judgePost(acting: Acting, posting: Posting, own: Own): Promise<PostAnswer> {
  const { context, now } = acting;
  const required = await requiredByPost(context.deps.db, context.orgId, [own.read.shift.postId]);
  const from = giverOf(own.me, own.read, required);
  const settings = swapSettings(context.org, posting.at.period);
  const verdict = checkGiveawayPost({ from, settings, now });
  if (!verdict.ok) return verdict;
  return { ok: true, swapId: writePost(acting, posting, own) };
}

/** Writes the offer, the giver's phone and the audit entry; returns the new swap's ID. */
function writePost(acting: Acting, posting: Posting, own: Own): string {
  const { transaction, context } = acting;
  const swapRef = context.deps.db.collection(`orgs/${context.orgId}/swaps`).doc();
  transaction.create(swapRef, giveawayOf(acting, posting.input, own));
  // The giver's phone goes to whoever takes it, never to every member who sees the offer.
  const contacts = contactsOf(posting.profiles, context.memberId, null);
  transaction.create(swapRef.collection('private').doc('contacts'), contacts);
  auditPost(acting, posting.input, swapRef.id);
  return swapRef.id;
}

function auditPost(acting: Acting, input: PostInput, swapId: string): void {
  auditAs(acting, {
    action: 'swap.post',
    periodId: input.periodId,
    shiftId: input.shiftId,
    memberIds: [acting.context.memberId],
    params: { swapId },
  });
}

function giveawayOf(acting: Acting, input: PostInput, own: Own): Record<string, unknown> {
  const { context } = acting;
  const expiresAt = swapExpiresAt([own.read.shift.startsAt], context.org.settings.swapCutoffHours);
  const { assignmentId } = own;
  return {
    ...newSwap(acting, input.periodId, expiresAt),
    type: 'giveaway',
    from: { memberId: context.memberId, shiftId: input.shiftId, assignmentId },
    to: null,
    assignmentIds: [assignmentId],
  };
}

export const postGiveaway = withMember('member', {
  input: postInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<PostAnswer> => {
    const at = await loadSwappablePeriod(context, input.periodId);
    const profiles = await profilesOf(context, [context.memberId]);
    if (!at || !profiles) return { ok: false, code: 'NOT_FOUND' };
    const posting = { context, input, at, profiles };
    const shiftRef = at.periodRef.collection('shifts').doc(input.shiftId);
    return guardedTransaction(context, [shiftRef], (transaction, snaps) =>
      postIn(transaction, posting, snaps),
    );
  },
});

/** A giveaway being taken, with what was read before the transaction. */
type Take = SwapSetup & {
  context: MemberContext;
  ref: DocumentReference;
  swap: SwapDoc;
  admins: string[];
};

/** The take inside its transaction, once the swap, the shift and both parties are read. */
type Taking = {
  answering: Answering;
  take: Take;
  read: ShiftRead;
  parties: Map<string, Party>;
  related: QuerySnapshot;
};

async function takeIn(transaction: Transaction, take: Take, snaps: Snaps): Promise<TakeAnswer> {
  const { context } = take;
  const { from } = take.swap;
  const related = await relatedSwaps(transaction, context, [from.assignmentId]);
  const parties = await readParties(transaction, context, take);
  const [swapSnap, shiftSnap] = snaps;
  const read = shiftReadOf(shiftSnap);
  if (!read) return { ok: false, code: 'NOT_FOUND' };
  const swap = swapIn(swapSnap, ['open']);
  if ('ok' in swap) return swap;
  const memberIds = [from.memberId, context.memberId];
  const answering = { acting: actingIn(transaction, context), ref: take.ref, swap, memberIds };
  return judgeTake({ answering, take, read, parties, related });
}

async function judgeTake(taking: Taking): Promise<TakeAnswer> {
  const { answering, take } = taking;
  if (!holdsSide(taking.read.shift, answering.swap.from)) return cancelTake(answering);
  const verdict = await takeVerdict(taking);
  if (!verdict) return { ok: false, code: 'NOT_FOUND' };
  // A taker who can't take it leaves the giveaway open for the others. The taker is `to`: the
  // giver's side reaches them without its rule.
  if (!verdict.ok) return refusalFor(verdict, 'to');
  // The taker's phone joins the giver's from the moment they take it.
  const phone = take.profiles.get(take.context.memberId)?.phone ?? null;
  answering.acting.transaction.update(answering.ref.collection('private').doc('contacts'), {
    to: phone,
  });
  if (verdict.needsAdmin) return holdTake(taking);
  completeTake(taking);
  return { ok: true, status: 'done' };
}

/** The giver no longer holds the shift: the giveaway is cancelled by no one's decision. */
function cancelTake(answering: Answering): TakeAnswer {
  const { acting, ref, swap } = answering;
  const closing = { status: 'cancelled', cancelReason: 'shiftChanged', decidedBy: null } as const;
  acting.transaction.update(ref, closed(closing, acting.now));
  auditSwap(answering, 'swap.cancel', { reason: 'shiftChanged' }, swap.from.shiftId);
  return { ok: false, code: 'SHIFT_CHANGED' };
}

async function takeVerdict({
  answering,
  take,
  read,
  parties,
}: Taking): Promise<SwapVerdict | null> {
  const { context, now } = answering.acting;
  const giver = parties.get(answering.swap.from.memberId);
  const taker = parties.get(context.memberId);
  if (!giver || !taker) return null;
  const required = await requiredByPost(context.deps.db, context.orgId, [read.shift.postId]);
  const from = giverOf(giver, read, required);
  const settings = swapSettings(context.org, take.at.period);
  return checkGiveawayTake({ from, taker, settings, now });
}

function holdTake({ answering, take, read }: Taking): TakeAnswer {
  const { from } = answering.swap;
  const takenBy = take.context.memberId;
  answering.acting.transaction.update(answering.ref, { status: 'pendingAdmin', takenBy });
  const shown = { shiftId: from.shiftId, shift: read.shift };
  holdForAdmin(answering, { requester: from.memberId, admins: take.admins, shown });
  auditSwap(answering, 'swap.pendingAdmin', {}, from.shiftId);
  return { ok: true, status: 'pendingAdmin' };
}

function completeTake({ answering, take, read, parties, related }: Taking): void {
  const { from } = answering.swap;
  completeSwap(answering, {
    at: take.at,
    moves: [moveOf(read, from, take.context.memberId, take.profiles)],
    parties,
    related,
    isApprovedByAdmin: false,
    adminMemberIds: take.admins,
  });
}

/** The giveaway the caller may take, or null when it is not one. */
async function loadTake(context: MemberContext, swapId: string): Promise<Take | null> {
  const loaded = await loadSwap(context, swapId);
  if (loaded?.swap.type !== 'giveaway') return null;
  const at = await loadSwappablePeriod(context, loaded.swap.periodId);
  const profiles = await profilesOf(context, [loaded.swap.from.memberId, context.memberId]);
  if (!at || !profiles) return null;
  const admins = await adminMemberIds(context.deps.db, context.orgId);
  return { ...loaded, context, at, profiles, admins };
}

export const takeGiveaway = withMember('member', {
  input: takeInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<TakeAnswer> => {
    const take = await loadTake(context, input.swapId);
    if (!take) return { ok: false, code: 'NOT_FOUND' };
    const shiftRef = take.at.periodRef.collection('shifts').doc(take.swap.from.shiftId);
    return guardedTransaction(context, [take.ref, shiftRef], (transaction, snaps) =>
      takeIn(transaction, take, snaps),
    );
  },
});
