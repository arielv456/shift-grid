// What leaving does to a member's shifts: every assignment that has not started yet is removed
// and its place reopens; the other admins are told, because those shifts may now be under-staffed.
// Past assignments keep the name. One transaction per shift, like an admin's removal.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  parseMemberState,
  parsePeriod,
  parseShift,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import type { MemberContext } from '../lib/callable.ts';
import { errorKind } from '../lib/error-kind.ts';
import { addOutbox } from '../lib/outbox.ts';
import { readStates, removeAssignments, type States } from '../periods/assignments.ts';
import { adminMemberIds } from '../periods/core.ts';
import { OPEN_STATUSES, periodsIn } from './erase.ts';

/** One member taken off the shifts still ahead of them, counted per shift. */
type Leaving = { context: MemberContext; memberId: string; now: number; removed: number };

type ShiftAt = { periodRef: DocumentReference; shiftRef: DocumentReference };

/** What the shift's transaction read. */
type Found = ShiftAt & {
  period: Period;
  shiftSnap: DocumentSnapshot;
  shift: ShiftDoc;
  states: States;
};

/** Removes one shift's assignment of the member; true when one was removed. */
function removeFromShift(leaving: Leaving, at: ShiftAt): Promise<boolean> {
  return leaving.context.deps.db.runTransaction((transaction) =>
    removeIn(transaction, leaving, at),
  );
}

async function removeIn(transaction: Transaction, leaving: Leaving, at: ShiftAt): Promise<boolean> {
  const { memberId } = leaving;
  const [periodSnap, shiftSnap] = await transaction.getAll(at.periodRef, at.shiftRef);
  const states = await readStates(transaction, at.periodRef, [memberId]);
  if (!periodSnap?.exists || !shiftSnap?.exists) return false;
  const shift = parseShift(shiftSnap.data());
  if (shift.startsAt <= leaving.context.deps.now()) return false;
  const ids = shift.assignments.filter((item) => item.memberId === memberId).map((item) => item.id);
  if (ids.length === 0) return false;
  const period = parsePeriod(periodSnap.data());
  removeOwn(transaction, leaving, { ...at, period, shiftSnap, shift, states }, ids);
  return true;
}

function removeOwn(transaction: Transaction, leaving: Leaving, found: Found, ids: string[]): void {
  removeAssignments(transaction, {
    context: leaving.context,
    periodRef: found.periodRef,
    period: found.period,
    shiftRef: found.shiftRef,
    shift: found.shift,
    rawAssignments: found.shiftSnap.get('assignments') as { id: string; memberId: string }[],
    assignmentIds: ids,
    states: found.states,
    // The member has left the org: the notice goes to the admins below, not to them.
    template: null,
    reason: 'left',
  });
}

/**
 * Takes a member who left off every shift still ahead and tells the other admins how many places
 * reopened. A shift that fails is logged with IDs and the others go on. Picks already on their way are
 * refused by the pick transaction's own access check; a shift a failure left behind waits for the
 * nightly check, which does not list it yet.
 */
export async function removeFutureAssignments(
  context: MemberContext,
  memberId: string,
): Promise<number> {
  const leaving = { context, memberId, now: context.deps.now(), removed: 0 };
  const periods = await periodsIn(context.deps.db, context.orgId, OPEN_STATUSES);
  for (const periodDoc of periods.docs) await removeInPeriod(leaving, periodDoc.ref);
  await tellAdmins(leaving);
  return leaving.removed;
}

async function removeInPeriod(leaving: Leaving, periodRef: DocumentReference): Promise<void> {
  const stateSnap = await periodRef.collection('memberStates').doc(leaving.memberId).get();
  if (!stateSnap.exists) return;
  const items = parseMemberState(stateSnap.data()).items;
  const ahead = new Set(
    items.filter((item) => item.startsAt > leaving.now).map((item) => item.shiftId),
  );
  for (const shiftId of ahead) {
    await tryRemove(leaving, { periodRef, shiftRef: periodRef.collection('shifts').doc(shiftId) });
  }
}

async function tryRemove(leaving: Leaving, at: ShiftAt): Promise<void> {
  try {
    if (await removeFromShift(leaving, at)) leaving.removed += 1;
  } catch (error) {
    logger.error('removing a left member from a shift failed', {
      orgId: leaving.context.orgId,
      periodId: at.periodRef.id,
      shiftId: at.shiftRef.id,
      error: errorKind(error),
    });
  }
}

async function tellAdmins({ context, memberId, now, removed }: Leaving): Promise<void> {
  const { db } = context.deps;
  const admins = (await adminMemberIds(db, context.orgId)).filter((id) => id !== context.memberId);
  if (admins.length === 0) return;
  const batch = db.batch();
  addOutbox(batch, db, context.orgId, now, {
    template: 'member.left',
    params: { memberId, removedShifts: removed },
    recipients: admins,
  });
  await batch.commit();
}
