// Completing a swap, inside the caller's transaction: each handed-over assignment is replaced by one
// for the new member (source `swap`), every affected member state is rewritten from its items, the
// swap is marked done, the other live swaps of the same assignments are cancelled and their members told,
// and the change is logged and announced. The period is never written.
import type {
  DocumentReference,
  DocumentSnapshot,
  QueryDocumentSnapshot,
  QuerySnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import { LIVE_SWAP_STATUSES, parseMemberState, parseSwap, type ShiftDoc } from '@shift-grid/rules';
import { auditAs, notify, type Acting } from '../lib/acting.ts';
import type { MemberContext } from '../lib/callable.ts';
import { completion } from '../periods/assignments.ts';
import { closed, swapParams, type Answering } from './outcome.ts';
import {
  swapMemberIds,
  type Party,
  type Profile,
  type ShiftRead,
  type Side,
  type SwapAt,
} from './parties.ts';

/** One assignment changing hands. */
export type Move = {
  shiftRef: DocumentReference;
  shift: ShiftDoc;
  /** The stored `assignments` array, untouched. */
  rawAssignments: { id: string; memberId: string }[];
  assignmentId: string;
  fromMemberId: string;
  toMemberId: string;
  toDisplayName: string;
};

export type Completion = {
  at: SwapAt;
  moves: Move[];
  parties: Map<string, Party>;
  /** Live swaps touching the moved assignments, read earlier in the same transaction. */
  related: QuerySnapshot;
  /** Members who acted themselves get no notice; an admin's approval tells both sides. */
  isApprovedByAdmin: boolean;
  /** The org's active admins: an automatic swap is announced to them. */
  adminMemberIds: string[];
};

/** The live swaps of these assignments: read inside the transaction, before any write. */
export function relatedSwaps(
  transaction: Transaction,
  context: MemberContext,
  assignmentIds: string[],
): Promise<QuerySnapshot> {
  const swaps = context.deps.db.collection(`orgs/${context.orgId}/swaps`);
  return transaction.get(
    swaps.where('assignmentIds', 'array-contains-any', assignmentIds).limit(100),
  );
}

type Profiles = Map<string, Profile>;

/** The side's assignment on the shift as read, handed to `to`. */
export const moveOf = (read: ShiftRead, side: Side, to: string, profiles: Profiles): Move => ({
  shiftRef: read.ref,
  shift: read.shift,
  rawAssignments: rawAssignmentsOf(read.snap),
  assignmentId: side.assignmentId,
  fromMemberId: side.memberId,
  toMemberId: to,
  toDisplayName: profiles.get(to)?.displayName ?? '',
});

/** Writes the new assignments and returns each new assignment ID by the shift it is on. */
const writeShifts = (acting: Acting, moves: Move[]): Map<string, string> =>
  new Map(moves.map((move) => [move.shiftRef.id, writeShift(acting, move)]));

function writeShift(acting: Acting, move: Move): string {
  const newId = move.shiftRef.collection('assignments').doc().id;
  const assignments = move.rawAssignments.map((assignment) =>
    assignment.id === move.assignmentId ? swapAssignment(acting, move, newId) : assignment,
  );
  acting.transaction.update(move.shiftRef, {
    assignments,
    assignedMemberIds: [...new Set(assignments.map((assignment) => assignment.memberId))],
  });
  return newId;
}

const swapAssignment = (acting: Acting, move: Move, id: string) => ({
  id,
  memberId: move.toMemberId,
  displayName: move.toDisplayName,
  source: 'swap',
  stageId: null,
  round: null,
  at: new Date(acting.now),
  by: acting.context.caller.uid,
});

/** What rewriting the parties' states needs: the moves and the new assignment IDs by shift. */
type Writing = { acting: Acting; at: SwapAt; moves: Move[]; created: Map<string, string> };

/** Rewrites a party's state: without what they handed over, with what they took. */
function writeState(writing: Writing, memberId: string, party: Party): void {
  const { state, ref, override } = party.entry;
  const handed = handedBy(writing.moves, memberId);
  const taken = takenBy(writing, memberId);
  const stored = state.exists ? (state.get('items') as { assignmentId: string }[]) : [];
  const parsed = state.exists ? parseMemberState(state.data()).items : [];
  const kept = parsed.filter((item) => !handed.has(item.assignmentId));
  writing.acting.transaction.set(ref, {
    v: 1,
    orgId: writing.acting.context.orgId,
    items: [...stored.filter((item) => !handed.has(item.assignmentId)), ...taken],
    ...completion(writing.at.period.rules, override, [...kept, ...taken]),
    updatedAt: new Date(writing.acting.now),
  });
}

const handedBy = (moves: Move[], memberId: string): Set<string> =>
  new Set(moves.filter((move) => move.fromMemberId === memberId).map((move) => move.assignmentId));

const takenBy = ({ moves, created }: Writing, memberId: string) =>
  moves
    .filter((move) => move.toMemberId === memberId)
    .map((move) => ({
      assignmentId: created.get(move.shiftRef.id) ?? '',
      shiftId: move.shiftRef.id,
      startsAt: new Date(move.shift.startsAt),
      endsAt: new Date(move.shift.endsAt),
      date: move.shift.date,
      categoryIds: move.shift.categoryIds,
      stageId: null,
      round: null,
      source: 'swap',
    }));

/** The other live swaps of the moved assignments become `cancelled`; their other members are told. */
function cancelRelated(answering: Answering, completion: Completion): void {
  for (const doc of completion.related.docs) {
    if (doc.ref.path === answering.ref.path) continue;
    if (LIVE_SWAP_STATUSES.includes(parseSwap(doc.data()).status)) {
      cancelOther(answering.acting, completion, doc);
    }
  }
}

function cancelOther(acting: Acting, completion: Completion, doc: QueryDocumentSnapshot): void {
  const other = parseSwap(doc.data());
  const closing = { status: 'cancelled', cancelReason: 'otherSwapDone', decidedBy: null } as const;
  acting.transaction.update(doc.ref, closed(closing, acting.now));
  const told = swapMemberIds(other).filter((id) => !completion.parties.has(id));
  // The moved assignment may be on either side of the other offer (its members are told).
  const move = completion.moves.find((item) => other.assignmentIds.includes(item.assignmentId));
  if (!move) return;
  const params = swapParams(doc.id, completion.at.periodRef.id, move.shiftRef.id, move.shift);
  notify(acting, { template: 'swap.cancelled', params, recipients: told });
}

/** The swap's own update: done, and for a giveaway who took it and their new assignment. */
function doneUpdate(answering: Answering, completion: Completion, created: Map<string, string>) {
  const { acting, swap } = answering;
  const [given] = completion.moves;
  const taker = swap.type === 'giveaway' ? given?.toMemberId : null;
  const decidedBy = acting.context.caller.uid;
  const done = { status: 'done', decidedAt: new Date(acting.now), decidedBy, cancelReason: null };
  if (!taker || !given) return done;
  const assignmentId = created.get(given.shiftRef.id) ?? '';
  return {
    ...done,
    takenBy: taker,
    to: { memberId: taker, shiftId: given.shiftRef.id, assignmentId },
  };
}

/**
 * The member whose shift changed hears of it, unless they did it themselves. A giveaway approved by an
 * admin also tells its taker, who waited for the decision.
 */
function swappedRecipients(answering: Answering, completion: Completion, move: Move): string[] {
  if (completion.isApprovedByAdmin) {
    return [move.fromMemberId, ...(answering.swap.type === 'giveaway' ? [move.toMemberId] : [])];
  }
  return move.fromMemberId === answering.acting.context.memberId ? [] : [move.fromMemberId];
}

function tellSwapped(answering: Answering, completion: Completion): void {
  const { acting, ref } = answering;
  const paramsOf = (move: Move) =>
    swapParams(ref.id, completion.at.periodRef.id, move.shiftRef.id, move.shift);
  for (const move of completion.moves) {
    const recipients = swappedRecipients(answering, completion, move);
    notify(acting, { template: 'shift.swapped', params: paramsOf(move), recipients });
  }
  const [first] = completion.moves;
  if (completion.isApprovedByAdmin || !first) return;
  const recipients = completion.adminMemberIds;
  notify(acting, { template: 'admin.swapDone', params: paramsOf(first), recipients });
}

function auditComplete({ acting, ref, swap }: Answering, completion: Completion): void {
  auditAs(acting, {
    action: 'swap.complete',
    periodId: completion.at.periodRef.id,
    memberIds: [...completion.parties.keys()],
    params: {
      swapId: ref.id,
      type: swap.type,
      shiftIds: completion.moves.map((move) => move.shiftRef.id),
      approvedByAdmin: completion.isApprovedByAdmin,
    },
  });
}

/** Completes the swap. Call after every read of the transaction. */
export function completeSwap(answering: Answering, completion: Completion): void {
  const { acting } = answering;
  const created = writeShifts(acting, completion.moves);
  const writing = { acting, at: completion.at, moves: completion.moves, created };
  for (const [memberId, party] of completion.parties) writeState(writing, memberId, party);
  acting.transaction.update(answering.ref, doneUpdate(answering, completion, created));
  cancelRelated(answering, completion);
  tellSwapped(answering, completion);
  auditComplete(answering, completion);
}

/** The stored shift's `assignments` as written, for a write-back that keeps instants as Timestamps. */
export const rawAssignmentsOf = (snap: DocumentSnapshot): { id: string; memberId: string }[] =>
  snap.get('assignments') as { id: string; memberId: string }[];
