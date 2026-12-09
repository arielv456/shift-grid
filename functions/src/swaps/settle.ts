// Settling live swaps that can no longer go ahead: past their window (`expired`), a shift whose
// assignment was cancelled, removed or reassigned some other way (`shiftChanged`), or a party who is no
// longer an active member (`memberLeft`). The dispatcher sweeps every live swap each run; a member's
// own cancel and an admin's removal of a member settle theirs at once. Accepting, taking and
// approving check the assignments again too, so a swap the sweep has not reached yet never completes.
import type {
  CollectionReference,
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  QuerySnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import {
  LIVE_SWAP_STATUSES,
  parseMember,
  parseShift,
  parseSwap,
  type ShiftDoc,
  type SwapDoc,
} from '@shift-grid/rules';
import { addAudit } from '../lib/audit.ts';
import { errorKind } from '../lib/error-kind.ts';
import { orgRefOf } from '../lib/org-path.ts';
import { addOutbox } from '../lib/outbox.ts';
import { SYSTEM } from '../periods/core.ts';
import { closed, swapParams } from './outcome.ts';
import { holdsSide, PARTY_FIELDS, swapMemberIds, swapSides } from './parties.ts';

/** Live swaps are few; a run settles at most this many, oldest window first. */
const SWEEP_LIMIT = 300;
const MEMBER_LIMIT = 50;

export type SettleOutcome = 'expired' | 'shiftChanged' | 'memberLeft' | null;

/** One swap's settling transaction, run by the system at one instant. */
type Sweep = { transaction: Transaction; db: Firestore; orgId: string; now: number };

/** What the transaction found: each side's shift (null when gone) and the parties who left. */
type Found = { shifts: (ShiftDoc | null)[]; left: string[] };

/** Why the swap ends, and who already knows: their own cancel, the admin's notice, or they left. */
type Ending = { outcome: NonNullable<SettleOutcome>; alreadyKnow: string[] };

/** A swap the sweep ends, with what its transaction found. */
type Settling = { ref: DocumentReference; swap: SwapDoc; found: Found; ending: Ending };

/** Settles one swap in its own transaction; returns what happened to it, or null when it stays live. */
export async function settleSwap(
  db: Firestore,
  orgId: string,
  ref: DocumentReference,
  now: number,
): Promise<SettleOutcome> {
  return db.runTransaction((transaction) => settleIn({ transaction, db, orgId, now }, ref));
}

async function settleIn(sweep: Sweep, ref: DocumentReference): Promise<SettleOutcome> {
  const snap = await sweep.transaction.get(ref);
  if (!snap.exists) return null;
  const swap = parseSwap(snap.data());
  // The swap's stored org must be the org of its path; a misplaced document is left alone.
  if (swap.orgId !== sweep.orgId || !LIVE_SWAP_STATUSES.includes(swap.status)) return null;
  const found = await readSettle(sweep, swap);
  const ending = endingOf(swap, found, sweep.now);
  if (!ending) return null;
  writeSettle(sweep, { ref, swap, found, ending });
  return ending.outcome;
}

async function readSettle(sweep: Sweep, swap: SwapDoc): Promise<Found> {
  const orgRef = sweep.db.doc(`orgs/${sweep.orgId}`);
  const shifts = orgRef.collection('periods').doc(swap.periodId).collection('shifts');
  const memberIds = swapMemberIds(swap);
  const shiftSnaps = await sweep.transaction.getAll(
    ...swapSides(swap).map((side) => shifts.doc(side.shiftId)),
  );
  const memberSnaps = await sweep.transaction.getAll(
    ...memberIds.map((memberId) => orgRef.collection('members').doc(memberId)),
  );
  const left = memberIds.filter((_, index) => !isActive(memberSnaps[index]));
  return { shifts: shiftSnaps.map((s) => (s.exists ? parseShift(s.data()) : null)), left };
}

const isActive = (memberSnap: DocumentSnapshot | undefined): boolean =>
  memberSnap?.exists === true && parseMember(memberSnap.data()).status === 'active';

function endingOf(swap: SwapDoc, found: Found, now: number): Ending | null {
  // The cutoff itself is still inside the window: expired only once it has passed.
  if (swap.expiresAt < now) return { outcome: 'expired', alreadyKnow: [] };
  const lost = swapSides(swap)
    .filter((side, index) => !holdsSide(found.shifts[index], side))
    .map((side) => side.memberId);
  if (lost.length > 0) return { outcome: 'shiftChanged', alreadyKnow: lost };
  return found.left.length > 0 ? { outcome: 'memberLeft', alreadyKnow: found.left } : null;
}

function writeSettle(sweep: Sweep, settling: Settling): void {
  const { outcome } = settling.ending;
  const isExpired = outcome === 'expired';
  const status = isExpired ? 'expired' : 'cancelled';
  const cancelReason = isExpired ? null : outcome;
  sweep.transaction.update(
    settling.ref,
    closed({ status, cancelReason, decidedBy: null }, sweep.now),
  );
  tellSettled(sweep, settling);
  auditSettled(sweep, settling);
}

function auditSettled({ transaction, db, orgId, now }: Sweep, settling: Settling): void {
  const { ref, swap, ending } = settling;
  const isExpired = ending.outcome === 'expired';
  addAudit(transaction, db, orgId, now, {
    action: isExpired ? 'swap.expire' : 'swap.cancel',
    actorUid: SYSTEM,
    actorMemberId: null,
    periodId: swap.periodId,
    memberIds: swapMemberIds(swap),
    params: isExpired ? { swapId: ref.id } : { swapId: ref.id, reason: ending.outcome },
  });
}

/** The parties who don't know yet hear of it, naming the first of the swap's shifts still there. */
function tellSettled(sweep: Sweep, { ref, swap, found, ending }: Settling): void {
  const recipients = swapMemberIds(swap).filter(
    (memberId) => !ending.alreadyKnow.includes(memberId),
  );
  const index = found.shifts.findIndex((shift) => shift !== null);
  const side = swapSides(swap)[index];
  const shift = found.shifts[index];
  if (!side || !shift) return;
  const params = swapParams(ref.id, swap.periodId, side.shiftId, shift);
  addOutbox(sweep.transaction, sweep.db, sweep.orgId, sweep.now, {
    template: 'swap.cancelled',
    params,
    recipients,
  });
}

async function settleAll(db: Firestore, refs: DocumentReference[], now: number): Promise<number> {
  let settled = 0;
  for (const ref of refs) {
    const orgRef = orgRefOf(ref);
    if (orgRef === null) continue;
    const orgId = orgRef.id;
    try {
      if ((await settleSwap(db, orgId, ref, now)) !== null) settled += 1;
    } catch (error) {
      // The next run tries again; until then an answer to it checks the assignments itself.
      logger.error('settling a swap failed', { orgId, swapId: ref.id, error: errorKind(error) });
    }
  }
  return settled;
}

/** The dispatcher's step: every live swap, across orgs (index on status + expiresAt). */
export async function settleLiveSwaps(db: Firestore, now: number): Promise<number> {
  const live = await db
    .collectionGroup('swaps')
    .where('status', 'in', [...LIVE_SWAP_STATUSES])
    .orderBy('expiresAt')
    .limit(SWEEP_LIMIT)
    .get();
  return settleAll(
    db,
    live.docs.map((doc) => doc.ref),
    now,
  );
}

const liveOn = (
  swaps: CollectionReference,
  field: string,
  memberId: string,
): Promise<QuerySnapshot> =>
  swaps
    .where(field, '==', memberId)
    .where('status', 'in', [...LIVE_SWAP_STATUSES])
    .limit(MEMBER_LIMIT)
    .get();

/** The live swaps one member is a party to, settled now: after their own cancel or their removal. */
export async function settleMemberSwaps(
  db: Firestore,
  orgId: string,
  memberId: string,
  now: number,
): Promise<number> {
  const swaps = db.collection(`orgs/${orgId}/swaps`);
  const found = await Promise.all(PARTY_FIELDS.map((field) => liveOn(swaps, field, memberId)));
  const refs = new Map(found.flatMap((snap) => snap.docs.map((doc) => [doc.ref.path, doc.ref])));
  return settleAll(db, [...refs.values()], now);
}
