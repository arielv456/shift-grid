import { describe, expect, it } from 'vitest';
import { boardStatus, currentPeriod, heldOf, homeStage, type MemberPeriod } from './board.ts';
import type { CheckInput } from './check.ts';
import { held, MEMBER, ROUNDS_PARAMS, shiftOn, TEMPLATE, TZ } from './fixtures.ts';
import type { PickingStage } from './picking.ts';
import { instantOf } from './time/zone.ts';

const at = (date: string, time: string): number => instantOf(date, time, TZ);
const stage = (
  id: string,
  method: PickingStage['method'],
  from: [string, string],
  to: [string, string],
): PickingStage =>
  method === 'open'
    ? { id, method, startsAt: at(...from), endsAt: at(...to), params: { perMemberCap: 2 } }
    : method === 'rounds'
      ? { id, method, startsAt: at(...from), endsAt: at(...to), params: ROUNDS_PARAMS }
      : { id, method, startsAt: at(...from), endsAt: at(...to), params: {} };

const OPEN = stage('open', 'open', ['2026-12-02', '20:00'], ['2026-12-04', '20:00']);
const MANUAL = stage('manual', 'manual', ['2026-12-04', '20:00'], ['2026-12-05', '08:00']);
const period = (
  stages: PickingStage[],
  status: MemberPeriod['status'] = 'active',
  startDate = '2026-12-06',
  endDate = '2026-12-12',
): MemberPeriod => ({ status, startDate, endDate, stages });

describe('the period a member sees', () => {
  const now = at('2026-12-03', '10:00');
  const running = { id: 'running', data: period([OPEN]) };
  const next = {
    id: 'next',
    data: period(
      [stage('o2', 'open', ['2026-12-09', '20:00'], ['2026-12-10', '20:00'])],
      'scheduled',
      '2026-12-13',
      '2026-12-19',
    ),
  };
  const over = {
    id: 'over',
    data: period(
      [stage('o0', 'open', ['2026-11-20', '20:00'], ['2026-11-21', '20:00'])],
      'closed',
      '2026-11-29',
      '2026-12-05',
    ),
  };
  const archived = {
    id: 'old',
    data: period(
      [stage('o-1', 'open', ['2026-11-10', '20:00'], ['2026-11-11', '20:00'])],
      'closed',
      '2026-11-15',
      '2026-11-21',
    ),
  };

  it('prefers the period running now, then the next to open, then the latest not yet over', () => {
    expect(currentPeriod([next, over, running], TZ, now)?.id).toBe('running');
    expect(currentPeriod([over, next], TZ, now)?.id).toBe('next');
    expect(currentPeriod([archived, over], TZ, now)?.id).toBe('over');
  });

  it('has nothing to show when every period is archived or a draft', () => {
    expect(currentPeriod([archived], TZ, now)).toBeNull();
    expect(currentPeriod([{ id: 'd', data: period([OPEN], 'draft') }], TZ, now)).toBeNull();
    expect(currentPeriod([], TZ, now)).toBeNull();
  });

  it('goes by the clock, not by a status the dispatcher has not moved yet', () => {
    const stillScheduled = { id: 'late', data: period([OPEN], 'scheduled') };
    expect(currentPeriod([next, stillScheduled], TZ, now)?.id).toBe('late');
  });
});

describe('the home screen by stage', () => {
  it('says there is no period, and that picking is ahead', () => {
    expect(homeStage(null, TZ, 0)).toEqual({ kind: 'none' });
    expect(homeStage(period([OPEN], 'draft'), TZ, 0)).toEqual({ kind: 'none' });
    expect(homeStage(period([OPEN], 'scheduled'), TZ, at('2026-12-01', '10:00'))).toEqual({
      kind: 'before',
      opensAt: OPEN.startsAt,
    });
  });

  it('is open inside an open stage, with its cap and its end', () => {
    expect(homeStage(period([OPEN, MANUAL]), TZ, at('2026-12-03', '10:00'))).toEqual({
      kind: 'open',
      stageId: 'open',
      cap: 2,
      endsAt: OPEN.endsAt,
    });
  });

  it('says the admins are assigning in a manual stage, between stages, and with no picking at all', () => {
    expect(homeStage(period([OPEN, MANUAL]), TZ, at('2026-12-04', '21:00'))).toEqual({
      kind: 'assigning',
    });
    const gap = stage('later', 'open', ['2026-12-05', '10:00'], ['2026-12-05', '20:00']);
    expect(homeStage(period([OPEN, gap]), TZ, at('2026-12-05', '09:00'))).toEqual({
      kind: 'assigning',
    });
    expect(homeStage(period([MANUAL], 'scheduled'), TZ, at('2026-12-01', '10:00'))).toEqual({
      kind: 'assigning',
    });
  });

  it('names a rounds or a preferences stage for their own screens', () => {
    const rounds = stage('r', 'rounds', ['2026-12-02', '20:00'], ['2026-12-04', '20:00']);
    const preferences = stage('p', 'preferences', ['2026-12-02', '20:00'], ['2026-12-04', '20:00']);
    const now = at('2026-12-03', '10:00');
    expect(homeStage(period([rounds]), TZ, now)).toEqual({
      kind: 'rounds',
      stage: rounds,
      endsAt: rounds.endsAt,
    });
    expect(homeStage(period([preferences]), TZ, now)).toEqual({
      kind: 'preferences',
      endsAt: preferences.endsAt,
    });
  });

  it('is closed once every stage has ended', () => {
    expect(homeStage(period([OPEN]), TZ, at('2026-12-05', '10:00'))).toEqual({ kind: 'closed' });
    expect(homeStage(period([OPEN], 'archived'), TZ, at('2026-12-20', '10:00'))).toEqual({
      kind: 'closed',
    });
  });
});

describe('a shift on the board', () => {
  const now = at('2026-12-03', '10:00');
  const base = (overrides: Partial<CheckInput> = {}): CheckInput => ({
    rules: TEMPLATE,
    override: null,
    shift: shiftOn('2026-12-08', 'evening'),
    member: MEMBER,
    held: [],
    adjacent: [],
    otherOrgs: [],
    actor: 'member',
    now,
    picking: { open: true, stageId: 'open', cap: null },
    ...overrides,
  });

  it('is free with the places left', () => {
    const shift = shiftOn('2026-12-08', 'evening', { headcount: 3, assignedMemberIds: ['m-2'] });
    expect(boardStatus(base({ shift }))).toEqual({ kind: 'free', left: 2 });
  });

  it('is the member’s own before anything else, and full before any rule', () => {
    const mine = shiftOn('2026-12-08', 'evening', { assignedMemberIds: ['m-1'] });
    expect(boardStatus(base({ shift: mine }))).toEqual({ kind: 'mine' });
    const full = shiftOn('2026-12-08', 'evening', { assignedMemberIds: ['m-2'] });
    const closed = { open: false, reason: 'closed', at: null } as const;
    expect(boardStatus(base({ shift: full, picking: closed }))).toEqual({ kind: 'full' });
  });

  it('is blocked with the first rule that stops the pick, and the rule it came from', () => {
    const evening = shiftOn('2026-12-08', 'evening');
    const night = shiftOn('2026-12-08', 'night');
    expect(boardStatus(base({ shift: night, held: [held(evening)] }))).toEqual({
      kind: 'blocked',
      failure: { code: 'REST', params: { restHours: 8, shiftId: evening.id } },
    });
    const day = shiftOn('2026-12-09', 'day');
    expect(boardStatus(base({ shift: day, held: [held(shiftOn('2026-12-08', 'day'))] }))).toEqual({
      kind: 'blocked',
      failure: { code: 'QUOTA_MAX', ruleId: 'q-day', params: { max: 1, label: 'day' } },
    });
  });

  it('turns member-state items into held shifts', () => {
    const shift = shiftOn('2026-12-08', 'evening');
    const item = {
      assignmentId: 'a-1',
      shiftId: shift.id,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      date: shift.date,
      categoryIds: shift.categoryIds,
      stageId: 'open',
    };
    expect(heldOf([item])).toEqual([held(shift, 'open')]);
  });
});
