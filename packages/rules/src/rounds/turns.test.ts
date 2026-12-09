import { describe, expect, it } from 'vitest';
import { held, MEMBER, ROUNDS_PARAMS, shiftOn, TEMPLATE, TZ } from '../fixtures.ts';
import { pickingAt, turnsStageAt, type PickingPeriod } from '../picking.ts';
import type { RoundState } from '../schema/rounds.ts';
import { instantOf } from '../time/zone.ts';
import {
  expectedTurnAt,
  finishedFields,
  memberAt,
  nextPosition,
  parallelRound,
  roundCap,
  turnAllowanceFor,
  turnFields,
  turnMemberId,
  turnQueue,
  turnsPicking,
  type RoundsStage,
  type TurnCandidate,
} from './turns.ts';

const at = (date: string, time: string): number => instantOf(date, time, TZ);
const MINUTE = 60_000;
const START = at('2026-12-04', '12:00');
const STAGE: RoundsStage = {
  id: 'stage-1',
  method: 'rounds',
  startsAt: START,
  endsAt: at('2026-12-06', '12:00'),
  params: ROUNDS_PARAMS,
};
const PARALLEL: RoundsStage = { ...STAGE, params: { ...ROUNDS_PARAMS, mode: 'parallel' } };

/** A state whose turn of `index` in round `round` started at `startedAt` and runs 30 minutes. */
const state = (extra: Partial<RoundState> = {}): RoundState => ({
  v: 1,
  orgId: 'org-a',
  stageId: STAGE.id,
  seed: '9f86d081884c7d659a2feaa0c55ad015',
  inputMemberIds: ['a', 'b', 'c'],
  order: ['a', 'b', 'c'],
  round: 1,
  index: 0,
  turnStartedAt: START,
  turnEndsAt: START + 30 * MINUTE,
  picksThisTurn: 0,
  turnAllowance: 1,
  ...extra,
});
const period = (stage: RoundsStage): PickingPeriod => ({
  status: 'active',
  endDate: '2026-12-31',
  stages: [stage],
});

describe('parallel rounds', () => {
  it('splits the stage time equally and caps each round cumulatively', () => {
    // 48 hours in 3 rounds: 16 hours each.
    expect(parallelRound(PARALLEL, START)).toBe(1);
    expect(parallelRound(PARALLEL, START + 16 * 60 * MINUTE - 1)).toBe(1);
    expect(parallelRound(PARALLEL, START + 16 * 60 * MINUTE)).toBe(2);
    expect(parallelRound(PARALLEL, PARALLEL.endsAt - 1)).toBe(3);
    expect(roundCap(PARALLEL.params, 2)).toBe(2);
  });

  it('opens for everyone with the round and its cap', () => {
    const now = START + 20 * 60 * MINUTE;
    expect(pickingAt(period(PARALLEL), TZ, now, { memberId: 'x', state: null })).toEqual({
      open: true,
      stageId: 'stage-1',
      cap: 2,
      round: 2,
    });
  });
});

describe('whose turn it is', () => {
  it('opens only for the member whose turn runs, with the round cap', () => {
    const now = START + MINUTE;
    expect(turnsPicking(STAGE, { memberId: 'a', state: state() }, now, TZ)).toEqual({
      open: true,
      stageId: 'stage-1',
      cap: 1,
      round: 1,
    });
    expect(turnsPicking(STAGE, { memberId: 'b', state: state() }, now, TZ)).toEqual({
      open: false,
      reason: 'notYourTurn',
      at: now + 30 * MINUTE,
    });
  });

  it('says not your turn, with no time, before the order is drawn', () => {
    expect(turnsPicking(STAGE, { memberId: 'a', state: null }, START, TZ)).toEqual({
      open: false,
      reason: 'notYourTurn',
      at: null,
    });
  });

  it('refuses the member once turnMinutes have passed, before anyone moves the turn on', () => {
    const after = START + 30 * MINUTE;
    expect(turnsPicking(STAGE, { memberId: 'a', state: state() }, after, TZ)).toMatchObject({
      open: false,
      reason: 'notYourTurn',
    });
    // The next member is told "now": the turn is theirs as soon as it is moved on.
    expect(turnsPicking(STAGE, { memberId: 'b', state: state() }, after, TZ)).toMatchObject({
      at: after,
    });
  });

  it('ends the turn when the member gave up or used the allowance', () => {
    const now = START + 5 * MINUTE;
    const givenUp = state({ turnEndsAt: now });
    const used = state({ picksThisTurn: 1 });
    expect(turnsPicking(STAGE, { memberId: 'a', state: givenUp }, now, TZ).open).toBe(false);
    expect(turnsPicking(STAGE, { memberId: 'a', state: used }, now, TZ).open).toBe(false);
  });

  it('follows the reversed order in round 2', () => {
    const second = state({ round: 2, index: 0 });
    expect(turnMemberId(second, STAGE.params)).toBe('c');
    expect(memberAt(second, STAGE.params, { round: 2, index: 2 })).toBe('a');
    expect(memberAt(second, STAGE.params, { round: 4, index: 0 })).toBeNull();
  });

  it('opens with no cap once every round has ended before the stage end (early finish)', () => {
    const done = state({ ...finishedFields(STAGE.params) });
    expect(turnMemberId(done, STAGE.params)).toBeNull();
    expect(turnsPicking(STAGE, { memberId: 'b', state: done }, START, TZ)).toEqual({
      open: true,
      stageId: 'stage-1',
      cap: null,
    });
  });

  it('closes at the stage end even with turns left', () => {
    const last = state({ turnEndsAt: STAGE.endsAt + 30 * MINUTE });
    expect(pickingAt(period(STAGE), TZ, STAGE.endsAt, { memberId: 'a', state: last })).toEqual({
      open: false,
      reason: 'closed',
      at: null,
    });
  });
});

describe('when a member can expect their turn', () => {
  it('counts a full turn for the running one and for each member ahead', () => {
    const now = START + 10 * MINUTE;
    expect(expectedTurnAt(STAGE, state(), 'c', now, TZ)).toBe(now + 60 * MINUTE);
  });

  it('wraps into the next round for a member whose turn this round has passed', () => {
    // Round 2 runs c, b, a: a waits for b, c (rest of round 1), then c, b.
    const now = START + 10 * MINUTE;
    expect(expectedTurnAt(STAGE, state({ index: 0 }), 'a', now, TZ)).toBe(now + 150 * MINUTE);
  });

  it('adds the quiet hours on the way', () => {
    const now = at('2026-12-04', '22:40');
    const late = state({ turnStartedAt: now, turnEndsAt: now + 30 * MINUTE });
    // Two turns ahead: 20 minutes until 23:00, 40 more from 07:00.
    expect(expectedTurnAt(STAGE, late, 'c', now, TZ)).toBe(at('2026-12-05', '07:40'));
  });

  it('has no time for a member with no turn left, or not in the order', () => {
    // Round 3 runs a, b, c and it is c's turn: a and b have had their last turn.
    const lastTurn = state({ round: 3, index: 2 });
    expect(expectedTurnAt(STAGE, lastTurn, 'a', START, TZ)).toBeNull();
    expect(expectedTurnAt(STAGE, lastTurn, 'b', START + MINUTE, TZ)).toBeNull();
    expect(expectedTurnAt(STAGE, state(), 'stranger', START, TZ)).toBeNull();
    expect(
      expectedTurnAt(STAGE, state({ ...finishedFields(STAGE.params) }), 'a', START, TZ),
    ).toBeNull();
  });
});

describe('the waiting card', () => {
  it('gives the place in line, who picks now, and when to expect the turn', () => {
    const now = START + 10 * MINUTE;
    expect(turnQueue(STAGE, state(), 'c', now, TZ)).toEqual({
      place: 2,
      currentMemberId: 'a',
      expectedAt: now + 60 * MINUTE,
    });
  });

  it('says place 1 and nobody picking when the turn before is over', () => {
    const after = START + 30 * MINUTE;
    expect(turnQueue(STAGE, state(), 'b', after, TZ)).toEqual({
      place: 1,
      currentMemberId: null,
      expectedAt: after,
    });
  });

  it('has no queue for a member with no turn left', () => {
    expect(turnQueue(STAGE, state({ round: 3, index: 2 }), 'a', START, TZ)).toBeNull();
  });

  it('finds the running stage only when it is a turns stage', () => {
    expect(turnsStageAt([STAGE], START)).toBe(STAGE);
    expect(turnsStageAt([PARALLEL], START)).toBeNull();
    expect(turnsStageAt([STAGE], STAGE.endsAt)).toBeNull();
  });
});

describe('moving the turn on', () => {
  it('goes to the next place, then to the next round', () => {
    expect(nextPosition({ round: 1, index: 0 }, 3)).toEqual({ round: 1, index: 1 });
    expect(nextPosition({ round: 1, index: 2 }, 3)).toEqual({ round: 2, index: 0 });
  });

  it('starts a turn now, with the quiet hours paused and the picks reset', () => {
    const now = at('2026-12-04', '23:30');
    expect(turnFields(STAGE, { round: 2, index: 1 }, 2, now, TZ)).toEqual({
      round: 2,
      index: 1,
      turnStartedAt: now,
      turnEndsAt: at('2026-12-05', '07:30'),
      picksThisTurn: 0,
      turnAllowance: 2,
      runsFrom: at('2026-12-05', '07:00'),
    });
  });
});

describe('a turn near the stage end', () => {
  it('ends with the stage, even when its clock would run on after the quiet hours', () => {
    const short = { ...STAGE, endsAt: at('2026-12-05', '06:00') };
    const fields = turnFields(short, { round: 1, index: 0 }, 1, at('2026-12-04', '23:30'), TZ);
    expect(fields.turnEndsAt).toBe(short.endsAt);
    // The clock would have started at 07:00, after the stage: the server sends no notice for it.
    expect(fields.runsFrom).toBeGreaterThan(short.endsAt);
  });
});

describe('who gets a turn', () => {
  const free = [shiftOn('2026-12-08', 'evening'), shiftOn('2026-12-09', 'day')];
  const candidate = (extra: Partial<TurnCandidate> = {}): TurnCandidate => ({
    isActive: true,
    hasLogin: true,
    check: {
      rules: TEMPLATE,
      override: null,
      member: MEMBER,
      held: [],
      adjacent: [],
      otherOrgs: [],
    },
    ...extra,
  });
  const allowance = (input: TurnCandidate, cap = 1, round = 1) =>
    turnAllowanceFor({
      candidate: input,
      stageId: 'stage-1',
      cap,
      round,
      shifts: free,
      now: START,
    });

  it('gives the round cap less what the member holds from the stage (carry-over)', () => {
    expect(allowance(candidate())).toBe(1);
    // Round 2 with nothing picked in round 1: the unused pick carries over.
    expect(allowance(candidate(), 2, 2)).toBe(2);
    const one = candidate({
      check: { ...candidate().check, held: [held(shiftOn('2026-12-10', 'night'))] },
    });
    expect(allowance(one, 2, 2)).toBe(1);
  });

  it('skips a member with no login, one who left, and one already at the round cap', () => {
    expect(allowance(candidate({ hasLogin: false }))).toBeNull();
    expect(allowance(candidate({ isActive: false }))).toBeNull();
    const full = candidate({
      check: { ...candidate().check, held: [held(shiftOn('2026-12-10', 'night'))] },
    });
    expect(allowance(full)).toBeNull();
  });

  it('skips a member at their total maximum, and one with no shift they could pick', () => {
    const atMax = candidate({
      check: {
        ...candidate().check,
        held: [
          held(shiftOn('2026-12-10', 'night'), null),
          held(shiftOn('2026-12-12', 'evening'), null),
        ],
      },
    });
    expect(allowance(atMax, 3, 3)).toBeNull();
    const restricted = candidate({
      check: {
        ...candidate().check,
        member: { ...MEMBER, restrictedCategoryIds: ['evening', 'day'] },
      },
    });
    expect(allowance(restricted)).toBeNull();
  });
});
