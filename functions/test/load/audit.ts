// After the bursts, the stored data is checked as a whole: no shift over its headcount, no member twice
// on a shift, the shift's two member lists agree, every member's state holds exactly the shifts they are on —
// members with no state document included — and nobody holds two overlapping shifts.
import type { Firestore } from 'firebase-admin/firestore';
import { parseMemberState, parseShift } from '@shift-grid/rules';

export type AuditReport = {
  shifts: number;
  assignments: number;
  overCapacity: number;
  duplicateMembers: number;
  listMismatch: number;
  stateMismatch: number;
  overlapping: number;
};

const sameSet = (a: string[], b: string[]): boolean =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

export async function auditPeriod(
  db: Firestore,
  orgId: string,
  periodId: string,
): Promise<AuditReport> {
  const periodRef = db.doc(`orgs/${orgId}/periods/${periodId}`);
  const [shiftSnaps, stateSnaps, accessSnaps] = await Promise.all([
    periodRef.collection('shifts').get(),
    periodRef.collection('memberStates').get(),
    db.collection(`orgs/${orgId}/access`).get(),
  ]);
  const shifts = shiftSnaps.docs.map((doc) => ({ id: doc.id, ...parseShift(doc.data()) }));
  const held = new Map<string, string[]>();
  for (const shift of shifts) {
    for (const memberId of shift.assignedMemberIds) {
      held.set(memberId, [...(held.get(memberId) ?? []), shift.id]);
    }
  }
  const states = new Map(stateSnaps.docs.map((doc) => [doc.id, parseMemberState(doc.data())]));
  const memberIds = accessSnaps.docs.map((doc) => String(doc.get('memberId')));
  let stateMismatch = 0;
  let overlapping = 0;
  for (const memberId of memberIds) {
    const items = states.get(memberId)?.items ?? [];
    if (
      !sameSet(
        items.map((item) => item.shiftId),
        held.get(memberId) ?? [],
      )
    )
      stateMismatch += 1;
    const isOverlapping = items.some((a, i) =>
      items.some((b, j) => i < j && a.startsAt < b.endsAt && b.startsAt < a.endsAt),
    );
    if (isOverlapping) overlapping += 1;
  }
  return {
    shifts: shifts.length,
    assignments: shifts.reduce((sum, shift) => sum + shift.assignedMemberIds.length, 0),
    overCapacity: shifts.filter((shift) => shift.assignedMemberIds.length > shift.headcount).length,
    duplicateMembers: shifts.filter(
      (shift) => new Set(shift.assignedMemberIds).size !== shift.assignedMemberIds.length,
    ).length,
    listMismatch: shifts.filter(
      (shift) =>
        !sameSet(
          shift.assignments.map((assignment) => assignment.memberId),
          shift.assignedMemberIds,
        ),
    ).length,
    stateMismatch,
    overlapping,
  };
}
