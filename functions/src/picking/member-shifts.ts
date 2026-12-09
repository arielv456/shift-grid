// The member's shifts as the rules engine reads them, from their state documents
// in the neighbouring periods. Shared by every transaction that adds an assignment.
import type { DocumentReference, DocumentSnapshot, Firestore } from 'firebase-admin/firestore';
import { heldOf, parseMemberState, type Period, type ShiftTime } from '@shift-grid/rules';

/** The member's state documents in the period before and after. */
export function adjacentRefs(
  db: Firestore,
  orgId: string,
  period: Period,
  memberId: string,
): DocumentReference[] {
  return [period.prevPeriodId, period.nextPeriodId]
    .filter((id) => id !== null)
    .map((id) => db.doc(`orgs/${orgId}/periods/${id}/memberStates/${memberId}`));
}

/** The member's shifts in those periods, for overlap, rest and consecutive. */
export function adjacentShifts(snaps: (DocumentSnapshot | undefined)[]): ShiftTime[] {
  return snaps.flatMap((snap) =>
    snap?.exists === true ? heldOf(parseMemberState(snap.data()).items) : [],
  );
}
