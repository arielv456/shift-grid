// Taking assignments off a shift. Every change to `assignments` also rewrites the member
// state of each affected member in the same transaction (integrity rule), tells them and is logged.
// The period document is only read here, never written.
import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import {
  effectiveRules,
  memberStatus,
  overrideOf,
  parseMemberState,
  parseOverride,
  parsePeriod,
  type OutboxTemplate,
  type Override,
  type Period,
  type RuleSet,
  type ShiftDoc,
} from '@shift-grid/rules';
import { actingIn, auditAs, notify, type Acting } from '../lib/acting.ts';
import type { MemberContext } from '../lib/callable.ts';
import { shiftParams } from '../lib/outbox.ts';
import { MAX_MEMBERS } from './store.ts';

type Ref = DocumentReference;
type Snap = DocumentSnapshot | undefined;
export type StateEntry = { ref: Ref; state: DocumentSnapshot; override: Override | null };
export type States = Map<string, StateEntry>;
/** An entry of the stored `assignments` array, read as it is. */
export type RawAssignment = { id: string; memberId: string };

const stateRefsOf = (periodRef: Ref, memberId: string): Ref[] => [
  periodRef.collection('memberStates').doc(memberId),
  periodRef.collection('overrides').doc(memberId),
];

/**
 * Reads the member state and the override of each member: inside a transaction (call before any write), or
 * straight from the database where nothing is to be locked.
 */
export async function readStates(
  transaction: Transaction | Firestore,
  periodRef: Ref,
  memberIds: string[],
): Promise<States> {
  const ids = [...new Set(memberIds)];
  if (ids.length === 0) return new Map();
  const snaps = await transaction.getAll(...ids.flatMap((id) => stateRefsOf(periodRef, id)));
  return new Map(
    ids.flatMap((memberId, index) => entryOf(memberId, snaps[index * 2], snaps[index * 2 + 1])),
  );
}

function entryOf(memberId: string, state: Snap, overrideSnap: Snap): [string, StateEntry][] {
  if (!state) return [];
  const stored = overrideSnap?.exists === true ? parseOverride(overrideSnap.data()) : null;
  return [[memberId, { ref: state.ref, state, override: overrideOf(stored) }]];
}

/** What a member state says about completion, from the shifts it lists. */
export function completion(
  rules: RuleSet,
  override: Override | null,
  held: { categoryIds: string[] }[],
): { complete: boolean; missing: { ruleId: string; deficit: number }[] } {
  const { complete, missing } = memberStatus(effectiveRules(rules, override), held);
  return { complete, missing };
}

type StoredItem = { assignmentId: string; shiftId: string };
type StateItem = ReturnType<typeof parseMemberState>['items'][number];
/** How a change rewrites a member state's items: as stored (instants stay Timestamps) and as parsed. */
type Rewrite = {
  stored: (items: StoredItem[]) => object[];
  parsed: (items: StateItem[]) => { categoryIds: string[] }[];
};
/** One rewrite of member states: in which transaction, under which rules, at what instant. */
type Rewriting = { transaction: Transaction; rules: RuleSet; now: number; rewrite: Rewrite };

/** A member with no state document holds nothing that is tracked yet, so there is nothing to rewrite. */
function rewriteStates(states: States, rewriting: Rewriting): void {
  for (const entry of states.values()) {
    if (entry.state.exists) rewriteState(entry, rewriting);
  }
}

function rewriteState({ ref, state, override }: StateEntry, rewriting: Rewriting): void {
  const { transaction, rules, now, rewrite } = rewriting;
  const items = parseMemberState(state.data()).items;
  transaction.update(ref, {
    // The stored items are written back as they are, so instants stay Timestamps.
    items: rewrite.stored(state.get('items') as StoredItem[]),
    ...completion(rules, override, rewrite.parsed(items)),
    updatedAt: new Date(now),
  });
}

/** Rewrites each member state without the given assignments. */
function writeStatesWithout(
  transaction: Transaction,
  states: States,
  rules: RuleSet,
  removedAssignmentIds: Set<string>,
  now: number,
): void {
  const isKept = (item: StoredItem | StateItem) => !removedAssignmentIds.has(item.assignmentId);
  const rewrite = {
    stored: (items: StoredItem[]) => items.filter(isKept),
    parsed: (items: StateItem[]) => items.filter(isKept),
  };
  rewriteStates(states, { transaction, rules, now, rewrite });
}

/** Rewrites `complete` and `missing` of each member state after the rules or an override changed. */
function writeStatesWith(
  transaction: Transaction,
  states: States,
  rules: RuleSet,
  now: number,
): void {
  writeStatesWithout(transaction, states, rules, new Set(), now);
}

type Moved = { startsAt: Date; endsAt: Date; date: string; categoryIds: string[] };

/** Rewrites each member state after one of its shifts got new hours or categories. */
export function writeStatesMoved(
  transaction: Transaction,
  states: States,
  rules: RuleSet,
  shiftId: string,
  moved: Moved,
  now: number,
): void {
  const rewrite = {
    stored: (items: StoredItem[]) =>
      items.map((item) => (item.shiftId === shiftId ? { ...item, ...moved } : item)),
    parsed: (items: StateItem[]) => items.map((item) => (item.shiftId === shiftId ? moved : item)),
  };
  rewriteStates(states, { transaction, rules, now, rewrite });
}

/** After the rules or an override changed: `complete` and `missing` of each member state, one member at a time. */
export async function refreshStates(
  db: Firestore,
  periodRef: Ref,
  now: number,
  onlyMemberId?: string,
): Promise<void> {
  const ids = onlyMemberId === undefined ? await stateIds(periodRef) : [onlyMemberId];
  for (const memberId of ids) {
    await db.runTransaction((transaction) => refreshState(transaction, periodRef, memberId, now));
  }
}

async function stateIds(periodRef: Ref): Promise<string[]> {
  const snap = await periodRef.collection('memberStates').limit(MAX_MEMBERS).select().get();
  return snap.docs.map((doc) => doc.id);
}

async function refreshState(
  transaction: Transaction,
  periodRef: Ref,
  memberId: string,
  now: number,
): Promise<void> {
  const snap = await transaction.get(periodRef);
  if (!snap.exists) return;
  const states = await readStates(transaction, periodRef, [memberId]);
  writeStatesWith(transaction, states, parsePeriod(snap.data()).rules, now);
}

/** The members holding the given assignments, once per assignment. */
export const holdersOf = (
  assignments: readonly RawAssignment[],
  ids: readonly string[],
): string[] =>
  assignments
    .filter((assignment) => ids.includes(assignment.id))
    .map((assignment) => assignment.memberId);

export type Removal = {
  context: MemberContext;
  periodRef: Ref;
  period: Period;
  shiftRef: Ref;
  shift: ShiftDoc;
  /** The stored `assignments` array, untouched. */
  rawAssignments: RawAssignment[];
  assignmentIds: string[];
  states: States;
  /** The notice to each removed member; null when they removed themselves. */
  template: OutboxTemplate | null;
  reason: string;
};

/**
 * Removes assignments from one shift: the shift, the member states, the notice to each member and the
 * audit entry. Returns the stored assignments that stay.
 */
export function removeAssignments(transaction: Transaction, removal: Removal): RawAssignment[] {
  const { period, shiftRef, rawAssignments } = removal;
  const gone = new Set(removal.assignmentIds);
  const kept = rawAssignments.filter((assignment) => !gone.has(assignment.id));
  const removedMembers = holdersOf(rawAssignments, removal.assignmentIds);
  if (removedMembers.length === 0) return kept;
  const acting = actingIn(transaction, removal.context);
  const assignedMemberIds = [...new Set(kept.map((assignment) => assignment.memberId))];
  transaction.update(shiftRef, { assignments: kept, assignedMemberIds });
  writeStatesWithout(transaction, removal.states, period.rules, gone, acting.now);
  tellRemoved(acting, removal, removedMembers);
  auditRemoved(acting, removal, removedMembers);
  return kept;
}

/** Not in a draft, nor to a member who cancelled their own. */
function tellRemoved(acting: Acting, removal: Removal, recipients: string[]): void {
  const { periodRef, shiftRef, shift, period, template } = removal;
  if (period.status === 'draft' || template === null) return;
  notify(acting, { template, params: shiftParams(periodRef.id, shiftRef.id, shift), recipients });
}

function auditRemoved(acting: Acting, removal: Removal, removedMembers: string[]): void {
  const { periodRef, shiftRef, reason, assignmentIds } = removal;
  auditAs(acting, {
    action: 'assignment.remove',
    periodId: periodRef.id,
    shiftId: shiftRef.id,
    memberIds: [...new Set(removedMembers)],
    params: { reason, assignmentIds },
  });
}
