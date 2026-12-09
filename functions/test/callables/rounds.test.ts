// A turns stage end to end on the emulator with a fake clock: the draw at the stage start,
// whose turn it is, a pick that uses the turn, giving up, a turn that runs out, carry-over into the next
// round, a cancel during a turn, quiet hours and the notice that is dropped once its turn is over,
// two moves racing, the open rest of the stage once every round has ended, and rotation.
// Runs with `npm run test:emulator`.
import {
  lotteryOrder,
  parseAudit,
  parseOrg,
  parsePeriod,
  parseRoundState,
  parseShift,
  roundOrder,
  turnsPicking,
  type RoundState,
  type RoundsStage,
} from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { runTurns } from '../../src/rounds/dispatch.ts';
import { startTurns } from '../../src/rounds/draw.ts';
import { isTurnNoticeCurrent } from '../../src/rounds/notice.ts';
import { advanceTurn } from '../../src/rounds/turns.ts';
import {
  TZ,
  at,
  MINUTE,
  STAGE,
  world,
  org,
  periodId,
  people,
  offlineId,
  periodPath,
  call,
  shiftOn,
  pick,
  giveUp,
  whoOf,
  round,
  current,
  turnNotices,
  useRoundsOrg,
} from './rounds-setup.ts';

useRoundsOrg();

async function target() {
  const periodRef = world.db.doc(periodPath());
  const period = parsePeriod((await periodRef.get()).data());
  const stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
  const stage = period.stages.find((item) => item.id === STAGE.id) as RoundsStage;
  return { db: world.db, org: stored, periodRef, period, stage };
}

/** The members with a login in the order of round `n`. */
function loginOrder(state: RoundState, n: number): string[] {
  return roundOrder(state.order, n, STAGE.params.orderBetweenRounds).filter((id) => people.has(id));
}

describe('a turns stage', () => {
  let first: string;
  let second: string;
  let third: string;

  it('answers "not your turn" before the order is drawn, never FULL', async () => {
    const [anyone] = [...people.keys()];
    const answer = await pick(anyone ?? '', '2031-01-05');
    expect(answer).toMatchObject({
      ok: false,
      code: 'PERIOD_CLOSED',
      params: { reason: 'notYourTurn' },
    });
  });

  it('draws a reproducible order at the stage start and starts the first turn', async () => {
    const start = world.deps.now();
    expect(await runTurns(world.db, start)).toMatchObject({ drawn: 1 });
    const state = await round();
    const everyone = [...people.keys(), offlineId, org.adminMemberId].sort();
    expect(state.inputMemberIds).toEqual(everyone);
    expect(state.order).toEqual(lotteryOrder(state.inputMemberIds, state.seed));
    [first = '', second = '', third = ''] = loginOrder(state, 1);
    // The no-login member and the admin at a maximum of 0 are passed over.
    expect(current(state)).toBe(first);
    expect(state).toMatchObject({
      round: 1,
      turnStartedAt: start,
      turnEndsAt: start + 30 * MINUTE,
    });
    const logged = (await world.db.collection(`orgs/${org.orgId}/audit`).get()).docs
      .map((doc) => parseAudit(doc.data()))
      .filter((entry) => entry.action === 'round.draw');
    expect(logged).toHaveLength(1);
    expect(logged[0]?.params).toMatchObject({ seed: state.seed, inputMemberIds: everyone });
    expect(await turnNotices()).toEqual([
      expect.objectContaining({
        recipients: [first],
        sendAt: start,
        params: expect.objectContaining({ periodId }) as unknown,
      }),
    ]);
    // A second run draws nothing and moves nothing.
    expect(await runTurns(world.db, world.deps.now())).toEqual({ drawn: 0, moved: 0 });
  });

  it('refuses a member out of turn with their expected time, even on a full shift', async () => {
    const answer = await pick(second, '2031-01-05');
    expect(answer).toMatchObject({
      ok: false,
      code: 'PERIOD_CLOSED',
      params: { reason: 'notYourTurn' },
    });
    expect(typeof answer.params?.at).toBe('number');
  });

  it('lets the member whose turn it is pick, and moves the turn on once the allowance is used', async () => {
    expect(await pick(first, '2031-01-05')).toMatchObject({ ok: true });
    const shift = parseShift(
      (await world.db.doc(`${periodPath()}/shifts/${shiftOn('2031-01-05')}`).get()).data(),
    );
    expect(shift.assignments).toEqual([
      expect.objectContaining({ memberId: first, stageId: STAGE.id, round: 1 }),
    ]);
    const state = await round();
    expect(current(state)).toBe(second);
    expect(state.picksThisTurn).toBe(0);
    expect((await turnNotices()).map((notice) => notice.recipients)).toEqual([[first], [second]]);
    // The member who just picked is now out of turn.
    expect(await pick(first, '2031-01-06')).toMatchObject({ code: 'PERIOD_CLOSED' });
  });

  it('gives up a turn: the next member gets it, and a second give-up is refused', async () => {
    expect(await giveUp(second)).toEqual({ ok: true });
    expect(current(await round())).toBe(third);
    expect(await giveUp(second)).toEqual({ ok: false, code: 'NOT_YOUR_TURN' });
  });

  it('refuses a turn that ran out, and moves it on once, however many movers race', async () => {
    world.advance(31 * MINUTE);
    // Out of time and not yet moved on: the stored turn no longer lets its member pick. (A pick would
    // move it on first, which in this reversed order hands round 2 straight back to the same member.)
    const stage = (await target()).stage;
    const over = await round();
    expect(current(over)).toBe(third);
    expect(turnsPicking(stage, { memberId: third, state: over }, world.deps.now(), TZ).open).toBe(
      false,
    );
    const before = (await turnNotices()).length;
    const moved = await Promise.all([
      advanceTurn(await target(), world.deps.now()),
      advanceTurn(await target(), world.deps.now()),
    ]);
    expect(moved.filter(Boolean)).toHaveLength(1);
    expect(await turnNotices()).toHaveLength(before + 1);
  });

  it('carries unused picks into the next round, in the reversed order', async () => {
    const state = await round();
    expect(state.round).toBe(2);
    const [opener, next] = loginOrder(state, 2);
    // Round 2 runs the other way: the member who ran out of time opens it with 2 picks (cap 2 × 1).
    expect(opener).toBe(third);
    expect(current(state)).toBe(third);
    expect(state.turnAllowance).toBe(2);
    // The same member's round-1 notice is not this turn's: only the new one is still current.
    const { org: stored } = await target();
    const mine = (await turnNotices()).filter((notice) => notice.recipients[0] === third);
    const currentNow = (notice: (typeof mine)[number]): Promise<boolean> =>
      isTurnNoticeCurrent(world.db, stored, notice, world.deps.now());
    expect(mine).toHaveLength(2);
    expect(await Promise.all(mine.map(currentNow))).toEqual([false, true]);
    expect(await pick(third, '2031-01-06')).toMatchObject({ ok: true });
    expect(current(await round())).toBe(third);
    // A cancel during the turn gives no pick back; the replacement waits for the next turn.
    const cancelled = await call('cancelMyShift', whoOf(third), {
      periodId,
      shiftId: shiftOn('2031-01-06'),
    });
    expect(cancelled).toMatchObject({ ok: true });
    expect(await round()).toMatchObject({ picksThisTurn: 1, turnAllowance: 2 });
    expect(await pick(third, '2031-01-07')).toMatchObject({ ok: true });
    const after = await round();
    expect(current(after)).toBe(next);
    expect(after.turnAllowance).toBe(2);
  });

  it('pauses the turn clock in the quiet hours and sends the notice when they end', async () => {
    world.advance(at('2031-01-01', '23:30') - world.deps.now());
    expect(await runTurns(world.db, world.deps.now())).toMatchObject({ moved: 1 });
    const state = await round();
    expect(current(state)).toBe(first);
    expect(state.turnAllowance).toBe(1);
    expect(state.turnEndsAt).toBe(at('2031-01-02', '07:30'));
    const notice = (await turnNotices()).at(-1);
    expect(notice).toMatchObject({ recipients: [first], sendAt: at('2031-01-02', '07:00') });
    // Still this member's turn at 07:00: the sender sends it.
    const { org: stored } = await target();
    expect(
      notice && (await isTurnNoticeCurrent(world.db, stored, notice, at('2031-01-02', '07:00'))),
    ).toBe(true);
  });

  it('opens the rest of the stage with no cap once every round has ended (early finish)', async () => {
    // The member may act in the quiet hours: only the clock pauses.
    expect(await giveUp(first)).toEqual({ ok: true });
    const state = await round();
    expect(state.round).toBe(3);
    expect(state.turnEndsAt).toBeNull();
    // The 07:00 notice for the turn just given up announces nothing any more: the sender drops it.
    const notice = (await turnNotices()).at(-1);
    const { org: stored } = await target();
    expect(
      notice && (await isTurnNoticeCurrent(world.db, stored, notice, at('2031-01-02', '07:00'))),
    ).toBe(false);
    expect(await pick(second, '2031-01-08')).toMatchObject({ ok: true });
    expect(await pick(second, '2031-01-09')).toMatchObject({ ok: true });
    const shift = parseShift(
      (await world.db.doc(`${periodPath()}/shifts/${shiftOn('2031-01-09')}`).get()).data(),
    );
    expect(shift.assignments[0]).toMatchObject({ memberId: second, round: null });
  });

  it('closes at the stage end', async () => {
    world.advance(STAGE.endsAt - world.deps.now());
    expect(await pick(first, '2031-01-10')).toMatchObject({
      code: 'PERIOD_CLOSED',
      params: { reason: 'closed' },
    });
    expect(await runTurns(world.db, world.deps.now())).toEqual({ drawn: 0, moved: 0 });
  });

  it("rotates: reverses the previous period's last drawn order, or draws a lottery with none", async () => {
    const base = await target();
    const previous = (await round()).order;
    const now = world.deps.now();
    const seed = '0123456789abcdef0123456789abcdef';
    const stage: RoundsStage = {
      ...base.stage,
      id: 'rotation',
      startsAt: now,
      endsAt: now + 24 * 60 * MINUTE,
      params: { ...base.stage.params, order: 'rotation' },
    };
    // This period stands in for the next one: its own drawn stage is the "previous" order.
    const next = { ...base, stage, period: { ...base.period, prevPeriodId: periodId } };
    expect(await startTurns(next, now, seed)).toBe(true);
    const stored = async (id: string): Promise<RoundState> =>
      parseRoundState((await world.db.doc(`${periodPath()}/rounds/${id}`).get()).data());
    expect((await stored('rotation')).order).toEqual([...previous].reverse());
    const fresh = {
      ...base,
      stage: { ...stage, id: 'rotation-first' },
      period: { ...base.period, prevPeriodId: null },
    };
    expect(await startTurns(fresh, now, seed)).toBe(true);
    const lone = await stored('rotation-first');
    expect(lone.order).toEqual(lotteryOrder(lone.inputMemberIds, seed));
  });
});
