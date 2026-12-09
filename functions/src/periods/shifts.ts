// The shifts of a period: deleting one, filling in the recurring ones, and what saving one shares
// with them. A deleted shift people were assigned to tells each of them.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { parsePeriod, parseShift, type Period, type ShiftDoc } from '@shift-grid/rules';
import { z } from 'zod';
import { auditAs, type Acting } from '../lib/acting.ts';
import {
  finish,
  withMember,
  type Answer,
  type Failure,
  type MemberContext,
} from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';
import { readStates, removeAssignments, type RawAssignment } from './assignments.ts';
import { docId, editablePeriod } from './core.ts';
import { shiftOverridesRef } from './findings.ts';
import { addMissingShifts, loadSetup, type PeriodAt, type Setup } from './store.ts';
import { refreshDerived } from './violations.ts';

type Ref = DocumentReference;

/** An admin's change to the shifts moves the version that picks are checked against. */
export async function bumpVersion(transaction: Transaction, periodRef: Ref): Promise<void> {
  const snap = await transaction.get(periodRef);
  if (snap.exists) {
    transaction.update(periodRef, { configVersion: parsePeriod(snap.data()).configVersion + 1 });
  }
}

type Shown = Pick<ShiftDoc, 'postId' | 'date' | 'startLocal' | 'endLocal' | 'headcount'>;

/** The stored fields an edit may change, as plain values for the audit log. */
export const shiftValues = (shift: Shown): Record<string, string | number> => ({
  postId: shift.postId,
  date: shift.date,
  startLocal: shift.startLocal,
  endLocal: shift.endLocal,
  headcount: shift.headcount,
});

const deleteInput = z.object({
  periodId: docId,
  shiftId: docId,
  /** Deleting a shift people are assigned to needs the admin's explicit confirmation. */
  isConfirmed: z.boolean(),
});
type DeleteInput = z.infer<typeof deleteInput>;
type DeleteCode = 'NOT_FOUND' | 'PERIOD_ARCHIVED' | 'HAS_ASSIGNMENTS' | 'STARTED';

export type DeleteShiftAnswer = Answer<object, DeleteCode>;

export const deleteShift = withMember('admin', {
  input: deleteInput,
  rateLimit: GENERAL_LIMIT,
  handler: deleteShiftAs,
});

type Deleting = {
  context: MemberContext;
  now: number;
  input: DeleteInput;
  periodRef: Ref;
  shiftRef: Ref;
};

async function deleteShiftAs(
  context: MemberContext,
  input: DeleteInput,
): Promise<DeleteShiftAnswer> {
  const { db } = context.deps;
  const now = context.deps.now();
  const periodRef = db.doc(`orgs/${context.orgId}/periods/${input.periodId}`);
  const shiftRef = periodRef.collection('shifts').doc(input.shiftId);
  const deleting = { context, now, input, periodRef, shiftRef };
  const answer = await db.runTransaction((transaction) => deleteIn(transaction, deleting));
  if (answer.ok) await refreshDerived(db, context.org, periodRef, now);
  return answer;
}

/** The notice and the logged reason of a deleted shift's assignments. */
const DELETED = { template: 'shift.deleted', reason: 'shiftDeleted' } as const;

async function deleteIn(transaction: Transaction, deleting: Deleting): Promise<DeleteShiftAnswer> {
  const found = await readDeletable(transaction, deleting);
  if (!found.ok) return found;
  const { period, shift, rawAssignments } = found;
  const states = await readStates(transaction, deleting.periodRef, shift.assignedMemberIds);
  const assignmentIds = shift.assignments.map((assignment) => assignment.id);
  const removal = { ...deleting, ...DELETED, period, shift, rawAssignments, assignmentIds, states };
  removeAssignments(transaction, removal);
  dropShift(transaction, deleting, period);
  auditDelete({ transaction, context: deleting.context, now: deleting.now }, deleting, shift);
  return finish(transaction, deleting.context, { ok: true });
}

type Deletable =
  | { ok: true; period: Period; shift: ShiftDoc; rawAssignments: RawAssignment[] }
  | Failure<DeleteCode>;

async function readDeletable(transaction: Transaction, deleting: Deleting): Promise<Deletable> {
  const [periodSnap, shiftSnap] = await transaction.getAll(deleting.periodRef, deleting.shiftRef);
  if (!periodSnap?.exists || !shiftSnap?.exists) return { ok: false, code: 'NOT_FOUND' };
  const period = parsePeriod(periodSnap.data());
  if (period.status === 'archived') return { ok: false, code: 'PERIOD_ARCHIVED' };
  const shift = parseShift(shiftSnap.data());
  const refusal = assignedRefusal(shift, deleting.input.isConfirmed, deleting.now);
  if (refusal) return refusal;
  const rawAssignments = shiftSnap.get('assignments') as RawAssignment[];
  return { ok: true, period, shift, rawAssignments };
}

type Assigned = Failure<'HAS_ASSIGNMENTS' | 'STARTED'> | null;

function assignedRefusal(shift: ShiftDoc, isConfirmed: boolean, now: number): Assigned {
  if (shift.assignments.length === 0) return null;
  // A shift that has started is history: reports and the members' records keep it.
  if (shift.startsAt <= now) return { ok: false, code: 'STARTED' };
  if (isConfirmed) return null;
  return { ok: false, code: 'HAS_ASSIGNMENTS', params: { count: shift.assignments.length } };
}

function dropShift(transaction: Transaction, { periodRef, shiftRef }: Deleting, period: Period) {
  transaction.delete(shiftOverridesRef(shiftRef));
  transaction.delete(shiftRef);
  transaction.update(periodRef, { configVersion: period.configVersion + 1 });
}

function auditDelete(acting: Acting, { periodRef, shiftRef }: Deleting, shift: ShiftDoc): void {
  auditAs(acting, {
    action: 'shift.delete',
    periodId: periodRef.id,
    shiftId: shiftRef.id,
    memberIds: shift.assignedMemberIds,
    before: shiftValues(shift),
  });
}

const regenerateInput = z.object({ periodId: docId, shiftTypeId: docId.optional() });
type RegenerateInput = z.infer<typeof regenerateInput>;

export type RegenerateShiftsAnswer = Answer<{ added: number }, 'NOT_FOUND' | 'PERIOD_ARCHIVED'>;

/**
 * "fill in recurring shifts": adds the shifts of the live recurring shifts (shift types) that the
 * period lacks. With `shiftTypeId`, only that one's — the period editor adds a new recurring shift to the
 * period it was made in, and nothing else.
 */
export const regenerateShifts = withMember('admin', {
  input: regenerateInput,
  rateLimit: GENERAL_LIMIT,
  handler: regenerate,
});

async function regenerate(
  context: MemberContext,
  input: RegenerateInput,
): Promise<RegenerateShiftsAnswer> {
  const editable = await editablePeriod(context, input.periodId);
  if (!editable.ok) return editable;
  const { at } = editable;
  const setup = await setupFor(at.db, at.org.orgId, input.shiftTypeId);
  // An unknown or archived recurring shift is not this period's to fill.
  const isUnknown = setup.shiftTypes.length === 0 && input.shiftTypeId !== undefined;
  if (isUnknown) return { ok: false, code: 'NOT_FOUND' };
  const added = await addMissingShifts(at.periodRef, at.org, at.period, setup);
  return finishGenerated(context, at, added);
}

/** Records the fill and recomputes the period, whether or not a shift was added. */
async function finishGenerated(context: MemberContext, at: PeriodAt, added: number) {
  const answer = await at.db.runTransaction((transaction) =>
    recordGenerated({ transaction, context, now: at.now }, at, added),
  );
  await refreshDerived(at.db, at.org, at.periodRef, at.now);
  return answer;
}

/** The org's setup, with only the one recurring shift when one is named. */
async function setupFor(
  db: Firestore,
  orgId: string,
  shiftTypeId: string | undefined,
): Promise<Setup> {
  const setup = await loadSetup(db, orgId);
  if (shiftTypeId === undefined) return setup;
  return { ...setup, shiftTypes: setup.shiftTypes.filter((type) => type.id === shiftTypeId) };
}

async function recordGenerated(
  acting: Acting,
  { periodRef }: PeriodAt,
  added: number,
): Promise<RegenerateShiftsAnswer> {
  if (added > 0) await bumpVersion(acting.transaction, periodRef);
  auditAs(acting, { action: 'shift.generate', periodId: periodRef.id, params: { added } });
  return finish(acting.transaction, acting.context, { ok: true, added });
}
