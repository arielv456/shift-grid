// `rounds` stages. Parallel rounds come from the clock alone. Turns come from the stored round state
// (`rounds/{stageId}`), which only the server writes; whose turn it is and whether it still runs is decided
// here, from that state and `now`, so the browser and the server answer alike. Pure: `now` is a parameter.
import { checkAssignment, type CheckInput, type Picking } from '../check.ts';
import type { StageTime } from '../period.ts';
import type { RoundState } from '../schema/rounds.ts';
import type { Shift } from '../types.ts';
import type { Instant } from '../time/zone.ts';
import { turnWindow, type QuietHours } from './clock.ts';
import { roundOrder } from './draw.ts';

export type RoundsParams = {
  rounds: number;
  picksPerRound: number;
  mode: 'parallel' | 'turns';
  turnMinutes: number;
  quietHours: QuietHours;
  order: 'lottery' | 'rotation';
  orderBetweenRounds: 'same' | 'reversed';
};
export type RoundsStage = StageTime & { method: 'rounds'; params: RoundsParams };

/** The member asking, and the stage's round state as last read (null before the order is drawn). */
export type TurnContext = { memberId: string; state: RoundState | null };

/** "By the end of round r a member may hold up to r × picksPerRound picks from this stage". */
export const roundCap = (params: RoundsParams, round: number): number =>
  round * params.picksPerRound;

/** Parallel rounds: the stage time split equally; round 1 at the start, the last until the end. */
export function parallelRound(stage: RoundsStage, now: Instant): number {
  const length = (stage.endsAt - stage.startsAt) / stage.params.rounds;
  const elapsed = Math.floor((now - stage.startsAt) / length) + 1;
  return Math.min(stage.params.rounds, Math.max(1, elapsed));
}

/** Every round has ended: the rest of the stage is `open` with no cap. */
export const isFinished = (state: RoundState, params: RoundsParams): boolean =>
  state.round > params.rounds;

/** Whose turn the state points at; null once every round has ended. */
export function turnMemberId(state: RoundState, params: RoundsParams): string | null {
  if (isFinished(state, params)) return null;
  return roundOrder(state.order, state.round, params.orderBetweenRounds)[state.index] ?? null;
}

/** The turn still runs: its time has not passed and it has picks left (the server enforces both). */
export const isTurnRunning = (state: RoundState, now: Instant): boolean =>
  state.turnEndsAt !== null && now < state.turnEndsAt && state.picksThisTurn < state.turnAllowance;

export type Position = { round: number; index: number };

/** The place after `position` in a order of `size` members: the next one, or the next round's first. */
export const nextPosition = (position: Position, size: number): Position =>
  position.index + 1 < size
    ? { round: position.round, index: position.index + 1 }
    : { round: position.round + 1, index: 0 };

/** The member at `position`, or null past the last round. */
export function memberAt(
  state: Pick<RoundState, 'order'>,
  params: RoundsParams,
  position: Position,
): string | null {
  if (position.round > params.rounds) return null;
  return roundOrder(state.order, position.round, params.orderBetweenRounds)[position.index] ?? null;
}

/**
 * How many turns come before the member's next one: the running turn counts, a turn that is over does
 * not. Null when the member has no turn left in this stage (or is not in the order).
 */
export function turnsAhead(
  state: RoundState,
  params: RoundsParams,
  memberId: string,
  now: Instant,
): number | null {
  const size = state.order.length;
  if (size === 0 || isFinished(state, params)) return null;
  const first = nextPosition({ round: state.round, index: state.index }, size);
  const queued = turnsUntil(state, params, memberId, first);
  return queued === null ? null : queued + (isTurnRunning(state, now) ? 1 : 0);
}

/** Turns from `start` until the member's; null when they have none left. */
function turnsUntil(
  state: RoundState,
  params: RoundsParams,
  memberId: string,
  start: Position,
): number | null {
  let position = start;
  for (let ahead = 0; ; ahead += 1) {
    const member = memberAt(state, params, position);
    if (member === null) return null;
    if (member === memberId) return ahead;
    position = nextPosition(position, state.order.length);
  }
}

/**
 * "expected around {time}": now plus a full `turnMinutes` for every turn ahead of the member, quiet
 * hours on the way included. Skips can't be foreseen, so it is the latest likely time. Null when the
 * member has no turn left in this stage.
 */
export function expectedTurnAt(
  stage: RoundsStage,
  state: RoundState,
  memberId: string,
  now: Instant,
  timeZone: string,
): Instant | null {
  const { params } = stage;
  const ahead = turnsAhead(state, params, memberId, now);
  if (ahead === null) return null;
  if (ahead === 0) return now;
  return turnWindow(now, ahead * params.turnMinutes, params.quietHours, timeZone).endsAt;
}

/** The waiting card: the member's place in line (1 = next), who picks now, and when to expect it. */
export type TurnQueue = { place: number; currentMemberId: string | null; expectedAt: Instant };

export function turnQueue(
  stage: RoundsStage,
  state: RoundState,
  memberId: string,
  now: Instant,
  timeZone: string,
): TurnQueue | null {
  const ahead = turnsAhead(state, stage.params, memberId, now);
  const expectedAt = expectedTurnAt(stage, state, memberId, now, timeZone);
  if (ahead === null || expectedAt === null) return null;
  const current = isTurnRunning(state, now) ? turnMemberId(state, stage.params) : null;
  return { place: Math.max(1, ahead), currentMemberId: current, expectedAt };
}

/** Whether `memberId` may pick now in a stage of turns, and up to which cap. */
export function turnsPicking(
  stage: RoundsStage,
  turn: TurnContext,
  now: Instant,
  timeZone: string,
): Picking {
  const { state, memberId } = turn;
  if (state === null) return { open: false, reason: 'notYourTurn', at: null };
  if (isFinished(state, stage.params)) return { open: true, stageId: stage.id, cap: null };
  if (turnMemberId(state, stage.params) === memberId && isTurnRunning(state, now)) {
    return ownTurn(stage, state.round);
  }
  const at = expectedTurnAt(stage, state, memberId, now, timeZone);
  return { open: false, reason: 'notYourTurn', at };
}

const ownTurn = ({ id, params }: RoundsStage, round: number): Picking => ({
  open: true,
  stageId: id,
  cap: roundCap(params, round),
  round,
});

export type TurnFields = Pick<
  RoundState,
  'round' | 'index' | 'turnStartedAt' | 'turnEndsAt' | 'picksThisTurn' | 'turnAllowance'
>;

/**
 * The fields of a new turn at `position`, starting now; its clock pauses in the quiet hours. It never ends
 * after the stage: "if `endsAt` arrives with turns left, the stage ends".
 */
export function turnFields(
  stage: RoundsStage,
  position: Position,
  allowance: number,
  now: Instant,
  timeZone: string,
): TurnFields & { runsFrom: Instant } {
  const { turnMinutes, quietHours } = stage.params;
  const { endsAt, runsFrom } = turnWindow(now, turnMinutes, quietHours, timeZone);
  const turnEndsAt = Math.min(endsAt, stage.endsAt);
  return { ...startedTurn(position, allowance, now), turnEndsAt, runsFrom };
}

const startedTurn = (
  { round, index }: Position,
  allowance: number,
  now: Instant,
): Omit<TurnFields, 'turnEndsAt'> => ({
  round,
  index,
  turnStartedAt: now,
  picksThisTurn: 0,
  turnAllowance: allowance,
});

/** The fields once every round has ended. */
export const finishedFields = (params: RoundsParams): TurnFields => ({
  round: params.rounds + 1,
  index: 0,
  turnStartedAt: null,
  turnEndsAt: null,
  picksThisTurn: 0,
  turnAllowance: 0,
});

export type TurnCandidate = {
  isActive: boolean;
  hasLogin: boolean;
  /** The member's check input without the shift; `picking`, `actor` and `now` are set here. */
  check: Omit<CheckInput, 'shift' | 'picking' | 'actor' | 'now'>;
};

export type AllowanceInput = {
  candidate: TurnCandidate;
  stageId: string;
  cap: number;
  round: number;
  shifts: readonly Shift[];
  now: Instant;
};

/**
 * The turn goes to the member only if they could pick something now — an active member with a
 * login, under the round's cap, with a shift the rules let them take (a member at their effective
 * `total.max` has none). Returns the turn's allowance, or null to skip them.
 */
export function turnAllowanceFor(input: AllowanceInput): number | null {
  const { candidate, stageId, cap, round, shifts, now } = input;
  if (!candidate.isActive || !candidate.hasLogin) return null;
  const fromStage = candidate.check.held.filter((shift) => shift.stageId === stageId).length;
  if (fromStage >= cap) return null;
  const picking: Picking = { open: true, stageId, cap, round };
  const canPick = shifts.some(
    (shift) => checkAssignment({ ...candidate.check, shift, picking, actor: 'member', now }).ok,
  );
  return canPick ? cap - fromStage : null;
}
