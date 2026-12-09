// What a pick and an admin assignment share: the setup read before the transaction, the check input,
// and the two writes that place a member on a shift — the assignment on the shift and the item in the
// member's state, with their completion (integrity rule). The period is read, never written.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  engineMember,
  engineShift,
  heldOf,
  parseMemberPrivate,
  parseMemberState,
  parsePeriod,
  parsePost,
  parseShift,
  type CheckInput,
  type HeldShift,
  type Member,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import type { MemberContext } from '../lib/callable.ts';
import { completion, type StateEntry } from '../periods/assignments.ts';
import { adjacentShifts } from './member-shifts.ts';

/** What changes rarely, read before the transaction so picks on different shifts never wait on it. */
export type Setup = {
  periodRef: DocumentReference;
  period: Period;
  shift: ShiftDoc;
  /** The shift's post's required qualifications. */
  required: string[];
  /** The member being placed, as the check reads them. */
  member: Member;
};

export type SetupIds = { periodId: string; shiftId: string; memberId: string };

/** The period, the shift, its post and the member's private document; null when either is unknown. */
export async function readSetup(context: MemberContext, ids: SetupIds): Promise<Setup | null> {
  const { db } = context.deps;
  const orgRef = db.doc(`orgs/${context.orgId}`);
  const periodRef = orgRef.collection('periods').doc(ids.periodId);
  const [periodSnap, shiftSnap, privateSnap] = await db.getAll(
    periodRef,
    periodRef.collection('shifts').doc(ids.shiftId),
    orgRef.collection('memberPrivate').doc(ids.memberId),
  );
  if (!periodSnap?.exists || !shiftSnap?.exists) return null;
  const shift = parseShift(shiftSnap.data());
  const secret = privateSnap?.exists === true ? parseMemberPrivate(privateSnap.data()) : null;
  const [period, required] = [parsePeriod(periodSnap.data()), await requiredOf(orgRef, shift)];
  return { periodRef, period, shift, required, member: engineMember(ids.memberId, secret) };
}

async function requiredOf(orgRef: DocumentReference, shift: ShiftDoc): Promise<string[]> {
  const snap = await orgRef.collection('posts').doc(shift.postId).get();
  return snap.exists ? parsePost(snap.data()).requiredQualificationIds : [];
}

/** The member's held shifts, from their state as read in the transaction. */
export const heldIn = (entry: StateEntry): HeldShift[] =>
  heldOf(entry.state.exists ? parseMemberState(entry.state.data()).items : []);

/** What the transaction read: the shift as it stands now, and the member's state and shifts. */
export type Live = {
  shiftSnap: DocumentSnapshot;
  shift: ShiftDoc;
  entry: StateEntry;
  held: HeldShift[];
  adjacent: CheckInput['adjacent'];
};

/** The live shift and member as the transaction read them. */
export const liveOf = (
  shiftSnap: DocumentSnapshot,
  entry: StateEntry,
  adjacentSnaps: (DocumentSnapshot | undefined)[],
): Live => ({
  shiftSnap,
  shift: parseShift(shiftSnap.data()),
  entry,
  held: heldIn(entry),
  adjacent: adjacentShifts(adjacentSnaps),
});

type PlacementCheck = Omit<CheckInput, 'actor' | 'now' | 'picking'>;

/** The check input for placing the setup's member on the live shift; the caller adds who and when. */
export function placementInput(setup: Setup, live: Live): PlacementCheck {
  const { shiftSnap, shift, entry, held, adjacent } = live;
  return {
    rules: setup.period.rules,
    override: entry.override,
    shift: engineShift(shiftSnap.id, shift, setup.required),
    member: setup.member,
    held,
    adjacent,
    // (another org's overlap, a warning only) is not computed yet.
    otherOrgs: [],
  };
}

export type NewAssignment = {
  id: string;
  memberId: string;
  displayName: string;
  source: 'pick' | 'admin' | 'auto';
  stageId: string | null;
  round: number | null;
  at: number;
  by: string;
};

/** One member placed on one shift: everything the two writes need. */
export type Placing = {
  context: MemberContext;
  setup: Setup;
  live: Live;
  assignment: NewAssignment;
};

/** Appends the assignment to the shift as stored, and the member to its people. */
export function addAssignment(transaction: Transaction, { live, assignment }: Placing): void {
  transaction.update(live.shiftSnap.ref, {
    // The stored array is written back as it is, with the new assignment at the end.
    assignments: [
      ...(live.shiftSnap.get('assignments') as unknown[]),
      storedAssignment(assignment),
    ],
    assignedMemberIds: [...live.shift.assignedMemberIds, assignment.memberId],
  });
}

/** Adds the new assignment's item to the member's state and recomputes their completion. */
export function addStateItem(transaction: Transaction, placing: Placing): void {
  const { context, setup, live, assignment } = placing;
  const { entry, held, shift } = live;
  const stored = (entry.state.exists ? entry.state.get('items') : []) as unknown[];
  const after = [...held, { categoryIds: shift.categoryIds }];
  transaction.set(entry.ref, {
    v: 1,
    orgId: context.orgId,
    items: [...stored, stateItem(live.shiftSnap.id, live.shift, assignment)],
    ...completion(setup.period.rules, entry.override, after),
    updatedAt: new Date(assignment.at),
  });
}

/** The assignment as stored on the shift: its instant as a date. */
export const storedAssignment = (assignment: NewAssignment): Record<string, unknown> => ({
  ...assignment,
  at: new Date(assignment.at),
});

type ItemShift = Pick<ShiftDoc, 'startsAt' | 'endsAt' | 'date' | 'categoryIds'>;

/** The item a new assignment adds to its member's state. */
export const stateItem = (
  shiftId: string,
  shift: ItemShift,
  assignment: NewAssignment,
): Record<string, unknown> => ({
  assignmentId: assignment.id,
  shiftId,
  startsAt: new Date(shift.startsAt),
  endsAt: new Date(shift.endsAt),
  date: shift.date,
  categoryIds: shift.categoryIds,
  stageId: assignment.stageId,
  round: assignment.round,
  source: assignment.source,
});
