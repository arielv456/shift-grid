// A member picks a shift. One transaction locks the shift, the member's state, their override
// and the request record: two picks of the last place, or two overlapping picks by one member, are
// serialized by Firestore and the second is judged on what the first wrote. The period is read, never
// written. What changes rarely (the period, the post, the member's qualifications) is read before
// the transaction, so picks on different shifts don't lock it. The member's own documents are locked inside
// it: their state in the neighbouring periods (two picks across a period boundary) and their
// access (a member removed while the pick was on its way) — per-member documents, so no one else waits.
// In a turns stage the round state is locked too: only the member whose turn it is can pick, and the pick
// that uses the turn's allowance ends the turn; the next turn starts after the commit.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  checkAssignment,
  failureOf,
  isFullBeforePick,
  parseAccess,
  parseMember,
  parseRoundState,
  pickingAt,
  turnsStageAt,
  type Failure as CheckFailure,
  type Picking,
  type RoundsStage,
  type RoundState,
} from '@shift-grid/rules';
import { z } from 'zod';
import { addAudit } from '../lib/audit.ts';
import {
  earlierAnswer,
  finish,
  withMember,
  type Failure,
  type MemberContext,
  type Refusal,
} from '../lib/callable.ts';
import { guarded } from '../lib/contention.ts';
import { PICK_LIMIT } from '../lib/rate-limit.ts';
import { readStates, type StateEntry } from '../periods/assignments.ts';
import { docId } from '../periods/core.ts';
import { nextTurnAfterPick, roundForPick } from '../rounds/for-pick.ts';
import { roundRef } from '../rounds/turns.ts';
import { adjacentRefs } from './member-shifts.ts';
import {
  addAssignment,
  addStateItem,
  liveOf,
  placementInput,
  readSetup,
  type Live,
  type NewAssignment,
  type Placing,
  type Setup,
} from './placement.ts';

export type PickAnswer =
  | { ok: true; assignmentId: string; configChanged: boolean }
  | ({ ok: false; configChanged: boolean } & Pick<CheckFailure, 'code' | 'ruleId' | 'params'>)
  | Failure<'NOT_FOUND' | 'BUSY' | Refusal>;

const pickInput = z.object({
  periodId: docId,
  shiftId: docId,
  /** The period's `configVersion` the client rendered with. */
  configVersion: z.number().int().min(0),
});
type PickInput = z.infer<typeof pickInput>;

/** Published statuses only: a draft answers like an unknown shift. */
const MEMBER_VISIBLE = ['scheduled', 'active', 'closed', 'archived'];

type Prepared = Setup & {
  displayName: string;
  adjacentRefs: DocumentReference[];
  /** The running turns stage, if the period is in one. */
  turns: RoundsStage | null;
};

/** One pick as the transaction sees it; `outcome` tells the caller whether the pick ended the turn. */
type Scope = {
  context: MemberContext;
  input: PickInput;
  prepared: Prepared;
  outcome: { turnEnded: boolean };
};

/** Everything read before the transaction; null when the shift is not one the member may see. */
async function prepare(context: MemberContext, input: PickInput): Promise<Prepared | null> {
  const { db } = context.deps;
  const { periodId, shiftId } = input;
  const [setup, memberSnap] = await Promise.all([
    readSetup(context, { periodId, shiftId, memberId: context.memberId }),
    db.doc(`orgs/${context.orgId}/members/${context.memberId}`).get(),
  ]);
  if (!setup || !memberSnap.exists || !MEMBER_VISIBLE.includes(setup.period.status)) return null;
  return {
    ...setup,
    displayName: parseMember(memberSnap.data()).displayName,
    adjacentRefs: adjacentRefs(db, context.orgId, setup.period, context.memberId),
    turns: turnsStageAt(setup.period.stages, context.deps.now()),
  };
}

type Read = {
  requestSnap: DocumentSnapshot | undefined;
  shiftSnap: DocumentSnapshot | undefined;
  accessSnap: DocumentSnapshot | undefined;
  adjacentSnaps: (DocumentSnapshot | undefined)[];
  turn: { ref: DocumentReference; round: RoundState } | null;
  mine: StateEntry | undefined;
};
type Turn = Read['turn'];

/** Every read of the transaction, before any write. */
async function readPick(transaction: Transaction, scope: Scope): Promise<Read> {
  const { context, input, prepared } = scope;
  const [requestSnap, shiftSnap, accessSnap, ...adjacentSnaps] = await transaction.getAll(
    context.requestRef,
    prepared.periodRef.collection('shifts').doc(input.shiftId),
    context.deps.db.doc(`orgs/${context.orgId}/access/${context.caller.uid}`),
    ...prepared.adjacentRefs,
  );
  const turn = await readTurn(transaction, prepared);
  const states = await readStates(transaction, prepared.periodRef, [context.memberId]);
  const mine = states.get(context.memberId);
  return { requestSnap, shiftSnap, accessSnap, adjacentSnaps, turn, mine };
}

async function readTurn(transaction: Transaction, prepared: Prepared): Promise<Turn> {
  if (prepared.turns === null) return null;
  const ref = roundRef(prepared.periodRef, prepared.turns.id);
  const snap = await transaction.get(ref);
  return snap.exists ? { ref, round: parseRoundState(snap.data()) } : null;
}

const isActive = (accessSnap: DocumentSnapshot | undefined): boolean =>
  accessSnap?.exists === true && parseAccess(accessSnap.data()).status === 'active';

/** The pick itself, as one transaction. */
async function pickInTransaction(scope: Scope): Promise<PickAnswer> {
  return scope.context.deps.db.runTransaction((transaction) => pickTransaction(transaction, scope));
}

async function pickTransaction(transaction: Transaction, scope: Scope): Promise<PickAnswer> {
  scope.outcome.turnEnded = false;
  const { context } = scope;
  const read = await readPick(transaction, scope);
  const done = (answer: PickAnswer): PickAnswer => finish(transaction, context, answer);
  // A pick that committed before its answer was lost is returned, not repeated.
  const earlier = earlierAnswer<PickAnswer>(read.requestSnap, context.caller.uid);
  if (earlier) return earlier;
  if (!isActive(read.accessSnap)) return done({ ok: false, code: 'NOT_ALLOWED' });
  const { shiftSnap, mine } = read;
  if (!shiftSnap?.exists || !mine) return done({ ok: false, code: 'NOT_FOUND' });
  return judgeAndWrite(transaction, scope, liveOf(shiftSnap, mine, read.adjacentSnaps), read.turn);
}

function judgeAndWrite(transaction: Transaction, scope: Scope, live: Live, turn: Turn): PickAnswer {
  const { context, input, prepared } = scope;
  const now = context.deps.now();
  const picking = pickingNow(scope, turn, now);
  const configChanged = prepared.period.configVersion > input.configVersion;
  const check = { ...placementInput(prepared, live), actor: 'member' as const, now, picking };
  const result = checkAssignment(check);
  const done = (answer: PickAnswer): PickAnswer => finish(transaction, context, answer);
  if (!result.ok) return done({ ok: false, configChanged, ...failureOf(result) });
  const assignment = newPick(scope, picking, now);
  writePick(transaction, { context, setup: prepared, live, assignment }, scope, turn);
  return done({ ok: true, assignmentId: assignment.id, configChanged });
}

const pickingNow = ({ context, prepared }: Scope, turn: Turn, now: number): Picking =>
  pickingAt(prepared.period, context.org.timezone, now, {
    memberId: context.memberId,
    state: turn?.round ?? null,
  });

/** Where the pick counts: the stage, and the round in a rounds stage. */
const stageOf = (picking: Picking): Pick<NewAssignment, 'stageId' | 'round'> =>
  picking.open
    ? { stageId: picking.stageId, round: picking.round ?? null }
    : { stageId: null, round: null };

function newPick(scope: Scope, picking: Picking, now: number): NewAssignment {
  const { context, input, prepared } = scope;
  const shiftRef = prepared.periodRef.collection('shifts').doc(input.shiftId);
  return {
    id: shiftRef.collection('assignments').doc().id,
    memberId: context.memberId,
    displayName: prepared.displayName,
    source: 'pick',
    ...stageOf(picking),
    at: now,
    by: context.caller.uid,
  };
}

function writePick(transaction: Transaction, placing: Placing, scope: Scope, turn: Turn): void {
  const { assignment } = placing;
  if (turn !== null && assignment.round !== null) {
    scope.outcome.turnEnded = countTurn(transaction, turn, assignment.at);
  }
  addAssignment(transaction, placing);
  addStateItem(transaction, placing);
  auditPick(transaction, scope, assignment);
}

/** The pick counts against the turn; the one that uses the allowance ends it now. */
function countTurn(transaction: Transaction, turn: NonNullable<Turn>, now: number): boolean {
  const picksThisTurn = turn.round.picksThisTurn + 1;
  const isEnded = picksThisTurn >= turn.round.turnAllowance;
  transaction.update(turn.ref, {
    picksThisTurn,
    ...(isEnded ? { turnEndsAt: new Date(now) } : {}),
  });
  return isEnded;
}

function auditPick(
  transaction: Transaction,
  { context, input, prepared }: Scope,
  assignment: NewAssignment,
): void {
  addAudit(transaction, context.deps.db, context.orgId, assignment.at, {
    action: 'assignment.pick',
    actorUid: context.caller.uid,
    actorMemberId: context.memberId,
    periodId: prepared.periodRef.id,
    shiftId: input.shiftId,
    memberIds: [context.memberId],
    params: pickParams(assignment),
  });
}

const pickParams = ({ id, stageId, round }: NewAssignment): Record<string, string | number> => ({
  assignmentId: id,
  ...(stageId === null ? {} : { stageId }),
  ...(round === null ? {} : { round }),
});

/** A pick that would surely meet FULL is answered without a transaction. */
async function fullBeforePick(
  context: MemberContext,
  input: PickInput,
  prepared: Prepared,
): Promise<PickAnswer | null> {
  const now = context.deps.now();
  const memberId = context.memberId;
  // Check 1 before check 3: out of turn is answered as such, never as FULL.
  const state = await roundForPick(context, prepared.periodRef, prepared.period, prepared.turns);
  const picking = pickingAt(prepared.period, context.org.timezone, now, { memberId, state });
  if (!isFullBeforePick({ shift: prepared.shift, memberId, picking, now })) return null;
  // Nothing is written, so nothing is recorded under the request ID; a retry asks again.
  const configChanged = prepared.period.configVersion > input.configVersion;
  return { ok: false, configChanged, code: 'FULL', params: {} };
}

/** The pick, then the next turn when this pick ended the member's. */
async function pickAndPass(
  context: MemberContext,
  input: PickInput,
  prepared: Prepared,
): Promise<PickAnswer> {
  const scope: Scope = { context, input, prepared, outcome: { turnEnded: false } };
  const answer = await pickInTransaction(scope);
  if (scope.outcome.turnEnded && prepared.turns !== null) {
    await nextTurnAfterPick(context, prepared.periodRef, prepared.period, prepared.turns);
  }
  return answer;
}

export const pickShift = withMember('member', {
  input: pickInput,
  rateLimit: PICK_LIMIT,
  handler: async (context, input): Promise<PickAnswer> => {
    const prepared = await prepare(context, input);
    if (!prepared) return { ok: false, code: 'NOT_FOUND' };
    const full = await fullBeforePick(context, input, prepared);
    // Firestore gave up under contention, or the same request ID raced itself.
    return full ?? guarded(context, () => pickAndPass(context, input, prepared));
  },
});
