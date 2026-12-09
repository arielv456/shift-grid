// One member's drafted places, published in one transaction: it locks the member's drafted shifts,
// state, override and neighbouring states, judges the member's whole set as it is now (`draftToPublish`),
// writes what still fits, and records the member as done on the draft, so nobody is assigned twice.
import {
  FieldValue,
  type DocumentReference,
  type DocumentSnapshot,
  type Transaction,
} from 'firebase-admin/firestore';
import {
  draftToPublish,
  engineMember,
  parseDraft,
  parseMember,
  parseMemberPrivate,
  parseShift,
  type HeldShift,
  type Period,
  type Shift,
  type Skipped,
} from '@shift-grid/rules';
import { auditAs, notify, type Acting } from '../lib/acting.ts';
import type { MemberContext } from '../lib/callable.ts';
import { completion, readStates, type StateEntry } from '../periods/assignments.ts';
import { postedShift, type RequiredByPost } from '../periods/posts.ts';
import { adjacentRefs, adjacentShifts } from '../picking/member-shifts.ts';
import { heldIn, stateItem, storedAssignment, type NewAssignment } from '../picking/placement.ts';

/** One publishing call: the draft, its period and what each post requires. */
export type Job = {
  context: MemberContext;
  period: Period;
  periodRef: DocumentReference;
  draftRef: DocumentReference;
  required: RequiredByPost;
};

/** A member and the shifts the draft gives them. */
export type Group = [memberId: string, shiftIds: string[]];

/** A drafted place publishing left out, as stored on the draft. */
type MemberSkip =
  | (Skipped & { memberId: string })
  | { shiftId: string; memberId: string; code: 'NOT_ACTIVE_MEMBER' | 'NOT_FOUND' };

export type Outcome = { written: number; skipped: MemberSkip[] };

/** One member's transaction, at the instant it acts. */
type Publishing = Acting & { job: Job; memberId: string; shiftIds: string[] };

type Found = { shift: Shift; snap: DocumentSnapshot };
type Written = { assignment: NewAssignment; shift: Shift };

/** Publishes the member's drafted places; returns what was skipped and how many were written. */
export function publishMember(job: Job, group: Group): Promise<Outcome> {
  return job.context.deps.db.runTransaction((transaction) => publishIn(transaction, job, group));
}

async function publishIn(transaction: Transaction, job: Job, group: Group): Promise<Outcome> {
  const read = await readMember(transaction, job, group);
  if (read.isDone) return { written: 0, skipped: [] };
  const [memberId, shiftIds] = group;
  const { context } = job;
  const at: Publishing = { transaction, context, now: context.deps.now(), job, memberId, shiftIds };
  const { member, entry } = read;
  if (member?.status !== 'active' || member.archived || !entry) return skipAll(at);
  const outcome = place(at, { ...read, entry }, member.displayName);
  markDone(at, outcome.skipped);
  return outcome;
}

function memberRefs(
  job: Job,
  memberId: string,
  shiftRefs: DocumentReference[],
): DocumentReference[] {
  const { db } = job.context.deps;
  const orgRef = db.doc(`orgs/${job.context.orgId}`);
  return [
    job.draftRef,
    orgRef.collection('members').doc(memberId),
    orgRef.collection('memberPrivate').doc(memberId),
    ...shiftRefs,
    ...adjacentRefs(db, job.context.orgId, job.period, memberId),
  ];
}

async function readMember(transaction: Transaction, job: Job, [memberId, shiftIds]: Group) {
  const shiftRefs = shiftIds.map((id) => job.periodRef.collection('shifts').doc(id));
  const refs = memberRefs(job, memberId, shiftRefs);
  const [draftSnap, memberSnap, privateSnap, ...rest] = await transaction.getAll(...refs);
  const states = await readStates(transaction, job.periodRef, [memberId]);
  const done = draftSnap?.exists === true ? parseDraft(draftSnap.data()).publishedMemberIds : null;
  return {
    isDone: done === null || done.includes(memberId),
    member: memberSnap?.exists === true ? parseMember(memberSnap.data()) : null,
    secret: privateSnap?.exists === true ? parseMemberPrivate(privateSnap.data()) : null,
    shiftSnaps: rest.slice(0, shiftRefs.length),
    adjacent: adjacentShifts(rest.slice(shiftRefs.length)),
    entry: states.get(memberId),
  };
}

type Read = Awaited<ReturnType<typeof readMember>> & { entry: StateEntry };

/** The member's found shifts that still fit, written; the rest skipped with the reason. */
function place(at: Publishing, read: Read, displayName: string): Outcome {
  const found = foundShifts(at.job, read.shiftSnaps);
  const held = heldIn(read.entry);
  const result = judge(at, read, held, found);
  const keptIds = new Set(result.kept.map((shift) => shift.id));
  const kept = found.filter((item) => keptIds.has(item.shift.id));
  const written = writeKept(at, displayName, kept);
  if (written.length > 0)
    recordWritten(at, read.entry, [...held, ...kept.map((item) => item.shift)], written);
  const skipped = result.skipped.map((item) => ({ ...item, memberId: at.memberId }));
  return { written: written.length, skipped: [...missingOf(at, found), ...skipped] };
}

/** The member's whole drafted set, judged against what they hold now. */
const judge = (at: Publishing, read: Read, held: HeldShift[], found: Found[]) =>
  draftToPublish({
    rules: at.job.period.rules,
    override: read.entry.override,
    member: engineMember(at.memberId, read.secret),
    held,
    drafted: found.map((item) => item.shift),
    adjacent: read.adjacent,
    now: at.now,
  });

const foundShifts = (job: Job, snaps: (DocumentSnapshot | undefined)[]): Found[] =>
  snaps.flatMap((snap) =>
    snap?.exists === true
      ? [{ snap, shift: postedShift(snap.id, parseShift(snap.data()), job.required) }]
      : [],
  );

const missingOf = ({ shiftIds, memberId }: Publishing, found: Found[]): MemberSkip[] =>
  shiftIds
    .filter((shiftId) => !found.some((item) => item.shift.id === shiftId))
    .map((shiftId) => ({ shiftId, memberId, code: 'NOT_FOUND' }));

/** Appends each kept place to its shift as stored. */
function writeKept(at: Publishing, displayName: string, kept: Found[]): Written[] {
  return kept.map(({ shift, snap }) => {
    const assignment = newAssignment(at, displayName, snap);
    at.transaction.update(snap.ref, {
      assignments: [...(snap.get('assignments') as unknown[]), storedAssignment(assignment)],
      assignedMemberIds: [...shift.assignedMemberIds, at.memberId],
    });
    return { assignment, shift };
  });
}

const newAssignment = (at: Publishing, displayName: string, snap: DocumentSnapshot) => ({
  id: snap.ref.collection('assignments').doc().id,
  memberId: at.memberId,
  displayName,
  source: 'auto' as const,
  stageId: null,
  round: null,
  at: at.now,
  by: at.context.caller.uid,
});

/** The member's state with the new items and completion, their one notice and the audit entry. */
function recordWritten(at: Publishing, entry: StateEntry, after: Held, written: Written[]): void {
  const stored = (entry.state.exists ? entry.state.get('items') : []) as unknown[];
  const items = written.map(({ assignment, shift }) => stateItem(shift.id, shift, assignment));
  at.transaction.set(entry.ref, {
    v: 1,
    orgId: at.context.orgId,
    items: [...stored, ...items],
    ...completion(at.job.period.rules, entry.override, after),
    updatedAt: new Date(at.now),
  });
  // Nobody hears while the period is still a draft: publishing the period tells them.
  if (at.job.period.status !== 'draft') tellWritten(at, written.length);
  auditWritten(at, written);
}

/** The shifts a state lists, as completion reads them. */
type Held = { categoryIds: string[] }[];

function tellWritten(at: Publishing, count: number): void {
  notify(at, {
    template: 'shift.assignedByDraft',
    params: { periodId: at.job.periodRef.id, count },
    recipients: [at.memberId],
  });
}

function auditWritten(at: Publishing, written: Written[]): void {
  auditAs(at, {
    action: 'assignment.auto',
    periodId: at.job.periodRef.id,
    memberIds: [at.memberId],
    params: {
      draftId: at.job.draftRef.id,
      shiftIds: written.map((item) => item.shift.id),
      assignmentIds: written.map((item) => item.assignment.id),
    },
  });
}

/** A member no longer active, or without a state: none of their places is published. */
function skipAll(at: Publishing): Outcome {
  const { memberId } = at;
  const code = 'NOT_ACTIVE_MEMBER' as const;
  const skipped = at.shiftIds.map((shiftId) => ({ shiftId, memberId, code }));
  markDone(at, skipped);
  return { written: 0, skipped };
}

/** Records the member as done on the draft, with what was skipped. */
function markDone(at: Publishing, skipped: MemberSkip[]): void {
  at.transaction.update(at.job.draftRef, {
    publishedMemberIds: FieldValue.arrayUnion(at.memberId),
    ...(skipped.length > 0 ? { skipped: FieldValue.arrayUnion(...skipped) } : {}),
  });
}
