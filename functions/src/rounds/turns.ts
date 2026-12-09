// Moving a turns stage along: the first turn after the draw, and the next turn whenever one is over
// (used up, given up, or out of time). Who is next is worked out from plain reads; the short transaction
// that writes it re-reads the round state and writes only if it is still the state the walk started from,
// so the dispatcher, a pick and a give-up can race and the turn moves once, with one notice.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import {
  finishedFields,
  isFinished,
  isTurnRunning,
  memberAt,
  nextPosition,
  parseRoundState,
  roundCap,
  turnAllowanceFor,
  turnFields,
  wallClock,
  type Org,
  type Period,
  type Position,
  type RoundState,
  type RoundsStage,
  type Shift,
  type TurnCandidate,
} from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import { errorKind } from '../lib/error-kind.ts';
import { addOutbox, type OutboxInput } from '../lib/outbox.ts';
import { freeShifts, loadCandidate } from './candidates.ts';

/** A walk stops after this many members; the rest is walked on the next call (bounded reads per call). */
export const MAX_WALK = 40;

export type TurnsTarget = {
  db: Firestore;
  org: Org;
  periodRef: DocumentReference;
  period: Period;
  stage: RoundsStage;
};

export const roundRef = (periodRef: DocumentReference, stageId: string): DocumentReference =>
  periodRef.collection('rounds').doc(stageId);

/** The fields that change from turn to turn; what the walk writes. */
export type TurnUpdate = Pick<
  RoundState,
  'round' | 'index' | 'turnStartedAt' | 'turnEndsAt' | 'picksThisTurn' | 'turnAllowance'
> & { notify: { memberId: string; at: number } | null };

/** The same turn as when the walk began: nobody moved it on in between. */
const isSameTurn = (a: RoundState, b: RoundState): boolean =>
  a.round === b.round &&
  a.index === b.index &&
  a.turnStartedAt === b.turnStartedAt &&
  a.turnEndsAt === b.turnEndsAt &&
  a.picksThisTurn === b.picksThisTurn;

/**
 * Walks the order from `from` (inclusive) to the first member who can take a turn. Ends with every
 * round done, or, after MAX_WALK members, with an over turn at the last one passed, so the next call goes on
 * from there. Nothing records who was passed over or why.
 */
async function walk(walking: Walk, from: Position): Promise<TurnUpdate> {
  const { target, state } = walking;
  const size = state.order.length;
  let position = from;
  for (let walked = 0; ; walked += 1) {
    const memberId = memberAt(state, target.stage.params, position);
    if (memberId === null || size === 0) return finished(target.stage);
    if (walked === MAX_WALK) return overAfter(walking, position);
    const turn = await turnFor(walking, memberId, position);
    if (turn) return turn;
    position = nextPosition(position, size);
  }
}

/** A walk through the order: the free shifts, read once, and each member, read once. */
type Walk = {
  target: TurnsTarget;
  state: RoundState;
  now: number;
  shifts: Shift[] | null;
  cache: Map<string, TurnCandidate>;
};

const walkOf = (target: TurnsTarget, state: RoundState, now: number): Walk => ({
  target,
  state,
  now,
  shifts: null,
  cache: new Map(),
});

const finished = (stage: RoundsStage): TurnUpdate => ({
  ...finishedFields(stage.params),
  notify: null,
});

/** Over at once: the next call starts after the member before this one. */
function overAfter({ target, state, now }: Walk, position: Position): TurnUpdate {
  const last = { ...position, index: position.index - 1 };
  const at = last.index < 0 ? { round: position.round - 1, index: state.order.length - 1 } : last;
  const fields = turnFields(target.stage, at, 0, now, target.org.timezone);
  return { ...fields, turnEndsAt: now, notify: null };
}

/** The member's turn at `at`, or null when they can't take one now. */
async function turnFor(walking: Walk, memberId: string, at: Position): Promise<TurnUpdate | null> {
  const { target, now } = walking;
  const shifts = (walking.shifts ??= await freeShifts(target, now));
  const candidate = await candidateOf(walking, memberId);
  const cap = roundCap(target.stage.params, at.round);
  const allowance = turnAllowanceFor({
    candidate,
    stageId: target.stage.id,
    cap,
    round: at.round,
    shifts,
    now,
  });
  return allowance === null ? null : turnAt(walking, memberId, at, allowance);
}

async function candidateOf(walking: Walk, memberId: string): Promise<TurnCandidate> {
  const candidate = walking.cache.get(memberId) ?? (await loadCandidate(walking.target, memberId));
  walking.cache.set(memberId, candidate);
  return candidate;
}

function turnAt(walking: Walk, memberId: string, at: Position, allowance: number): TurnUpdate {
  const { target, now } = walking;
  const { runsFrom, ...fields } = turnFields(target.stage, at, allowance, now, target.org.timezone);
  // A turn whose clock would start only after the stage has ended is announced to nobody.
  const notify = runsFrom < target.stage.endsAt ? { memberId, at: runsFrom } : null;
  return { ...fields, notify };
}

/** The turn notice ("it's your turn"): sent when the turn's clock starts running. */
export function addTurnNotice(
  transaction: Transaction,
  target: TurnsTarget,
  update: TurnUpdate,
  now: number,
): void {
  const { notify, turnStartedAt, turnEndsAt } = update;
  if (notify === null || turnEndsAt === null || turnStartedAt === null) return;
  addOutbox(transaction, target.db, target.org.orgId, Math.max(now, notify.at), {
    template: 'turn.yours',
    params: turnParams(target, turnEndsAt, turnStartedAt),
    recipients: [notify.memberId],
  });
}

function turnParams(target: TurnsTarget, endsAt: number, startedAt: number): NoticeParams {
  const end = wallClock(endsAt, target.org.timezone);
  return {
    periodId: target.periodRef.id,
    stageId: target.stage.id,
    date: end.date,
    time: end.time,
    // Tells this turn from the same member's next one, which may end at the same minute.
    startedAt,
  };
}

type NoticeParams = NonNullable<OutboxInput['params']>;

/** The turn fields as stored: instants as dates. */
export function storedTurn(update: TurnUpdate): Record<string, unknown> {
  return {
    round: update.round,
    index: update.index,
    turnStartedAt: update.turnStartedAt === null ? null : new Date(update.turnStartedAt),
    turnEndsAt: update.turnEndsAt === null ? null : new Date(update.turnEndsAt),
    picksThisTurn: update.picksThisTurn,
    turnAllowance: update.turnAllowance,
  };
}

/** Writes `update` if the round state is still `seen`; false when someone else moved it first. */
async function commit(
  target: TurnsTarget,
  seen: RoundState,
  update: TurnUpdate,
  now: number,
): Promise<boolean> {
  const ref = roundRef(target.periodRef, target.stage.id);
  return target.db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists || !isSameTurn(parseRoundState(snap.data()), seen)) return false;
    transaction.update(ref, storedTurn(update));
    addTurnNotice(transaction, target, update, now);
    return true;
  });
}

/**
 * Moves an over turn on to the next member who can take one (a pick that used the allowance, a give-up,
 * or the dispatcher after `turnEndsAt`). Does nothing while the turn still runs. Returns whether it moved.
 */
export async function advanceTurn(target: TurnsTarget, now: number): Promise<boolean> {
  const snap = await roundRef(target.periodRef, target.stage.id).get();
  if (!snap.exists) return false;
  const state = parseRoundState(snap.data());
  if (isFinished(state, target.stage.params) || isTurnRunning(state, now)) return false;
  const from = nextPosition({ round: state.round, index: state.index }, state.order.length);
  const update = await walk(walkOf(target, state, now), from);
  return commit(target, state, update, now);
}

/** The state a draw starts from, before its first turn is found. */
export function drawnState(drawn: Drawn): RoundState {
  return {
    v: 1,
    ...drawn,
    round: 1,
    index: 0,
    turnStartedAt: null,
    turnEndsAt: null,
    picksThisTurn: 0,
    turnAllowance: 0,
  };
}

/** What a draw decides: the input it shuffled, with its seed, and the order that came out. */
export type Drawn = Pick<RoundState, 'orgId' | 'stageId' | 'seed' | 'inputMemberIds' | 'order'>;

/** The first turn of a freshly drawn order, from the first place. */
export function firstTurn(
  target: TurnsTarget,
  state: RoundState,
  now: number,
): Promise<TurnUpdate> {
  return walk(walkOf(target, state, now), { round: 1, index: 0 });
}

/** Moves the turn on after a member's action; a failure is logged, and the dispatcher moves it next run. */
export async function advanceAfter(
  target: TurnsTarget,
  now: number,
  failure: string,
): Promise<void> {
  try {
    await advanceTurn(target, now);
  } catch (error) {
    const ids = { orgId: target.org.orgId, periodId: target.periodRef.id };
    logger.error(failure, { ...ids, error: errorKind(error) });
  }
}
