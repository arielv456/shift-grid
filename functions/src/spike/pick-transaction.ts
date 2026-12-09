// Prototype: the pick transaction shape, with minimal rules. It proves Firestore serializes
// concurrent picks: it locks the shift and the member state, never writes the period, and is idempotent.
// Not wired into index.ts. Kept with its emulator tests as the reference for the real pickShift, which
// replaces `checkMinimal` with checkAssignment and must close these gaps:
// memberId from the access document, strict IDs, the request record
// bound to the caller, period state, audit and outbox in the same transaction.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { z } from 'zod';
import { isContentionError } from '../lib/contention.ts';

export const pickInput = z.object({
  orgId: z.string().min(1),
  periodId: z.string().min(1),
  shiftId: z.string().min(1),
  memberId: z.string().min(1),
  requestId: z.string().min(8).max(64),
});
export type PickInput = z.infer<typeof pickInput>;
export type PickResult = { ok: true; assignmentId: string } | { ok: false; code: PickErrorCode };
export type PickErrorCode = 'FULL' | 'ALREADY_ASSIGNED' | 'OVERLAP' | 'NOT_FOUND' | 'BUSY';

const shiftDoc = z.object({
  v: z.literal(1),
  startsAt: z.number(),
  endsAt: z.number(),
  headcount: z.number().int().positive(),
  // Loose on purpose: the array is written back whole, so fields this code does not know must survive.
  assignments: z.array(z.looseObject({ id: z.string(), memberId: z.string() })),
  assignedMemberIds: z.array(z.string()),
});
type ShiftDoc = z.infer<typeof shiftDoc>;
const memberStateItem = z.object({
  assignmentId: z.string(),
  shiftId: z.string(),
  startsAt: z.number(),
  endsAt: z.number(),
});
const memberStateDoc = z.object({ v: z.literal(1), items: z.array(memberStateItem) });
type MemberStateItem = z.infer<typeof memberStateItem>;

/** Minimal rules for the spike: capacity, no duplicate, no overlap with the member's other shifts. */
export function checkMinimal(
  shift: ShiftDoc,
  memberId: string,
  items: MemberStateItem[],
): PickErrorCode | null {
  if (shift.assignedMemberIds.includes(memberId)) return 'ALREADY_ASSIGNED';
  if (shift.assignments.length >= shift.headcount) return 'FULL';
  if (items.some((item) => item.startsAt < shift.endsAt && shift.startsAt < item.endsAt))
    return 'OVERLAP';
  return null;
}

/**
 * Runs one pick. If Firestore gives up under contention the answer is `BUSY`. Sending the same
 * request ID again is always safe: the request record is written in the same transaction as the pick, so a
 * pick that did commit (a deadline can pass after the commit) is returned, not repeated.
 */
export async function runPick(
  db: Firestore,
  input: PickInput,
  now: number,
  newId: () => string,
): Promise<PickResult> {
  try {
    return await pickInTransaction(db, input, now, newId);
  } catch (error) {
    if (isContentionError(error)) return { ok: false, code: 'BUSY' };
    throw error;
  }
}

type Ref = DocumentReference;
/** One pick: its input, the documents it locks and the injected clock and ID source. */
type Picking = {
  input: PickInput;
  now: number;
  newId: () => string;
  shiftRef: Ref;
  stateRef: Ref;
  requestRef: Ref;
};
type Read = { shift: ShiftDoc; items: MemberStateItem[] };

/** One pick as a single Firestore transaction. `now` and `newId` are injected (no clock in logic). */
function pickInTransaction(
  db: Firestore,
  input: PickInput,
  now: number,
  newId: () => string,
): Promise<PickResult> {
  const picking = { ...refsOf(db, input), input, now, newId };
  return db.runTransaction((transaction) => pickIn(transaction, picking));
}

function refsOf(
  db: Firestore,
  input: PickInput,
): Pick<Picking, 'shiftRef' | 'stateRef' | 'requestRef'> {
  const org = db.collection('orgs').doc(input.orgId);
  const period = org.collection('periods').doc(input.periodId);
  return {
    shiftRef: period.collection('shifts').doc(input.shiftId),
    stateRef: period.collection('memberStates').doc(input.memberId),
    requestRef: org.collection('requests').doc(input.requestId),
  };
}

async function pickIn(transaction: Transaction, picking: Picking): Promise<PickResult> {
  const { shiftRef, stateRef, requestRef } = picking;
  const [request, shiftSnap, stateSnap] = await transaction.getAll(requestRef, shiftRef, stateRef);
  const previous = request?.data()?.result as PickResult | undefined;
  if (previous) return previous; // A repeat returns the first result.
  if (!shiftSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const shift = shiftDoc.parse(shiftSnap.data());
  const items = stateSnap?.exists ? memberStateDoc.parse(stateSnap.data()).items : [];
  const result = pickShift(transaction, picking, { shift, items });
  transaction.set(requestRef, { v: 1, result, at: picking.now });
  return result;
}

function pickShift(transaction: Transaction, picking: Picking, { shift, items }: Read): PickResult {
  const { input, now, shiftRef, stateRef } = picking;
  const error = checkMinimal(shift, input.memberId, items);
  if (error) return { ok: false, code: error };
  const assignmentId = picking.newId();
  transaction.update(shiftRef, {
    assignments: [...shift.assignments, { id: assignmentId, memberId: input.memberId, at: now }],
    assignedMemberIds: [...shift.assignedMemberIds, input.memberId],
  });
  const { startsAt, endsAt } = shift;
  const item = { assignmentId, shiftId: input.shiftId, startsAt, endsAt };
  transaction.set(stateRef, { v: 1, items: [...items, item], updatedAt: now });
  return { ok: true, assignmentId };
}
