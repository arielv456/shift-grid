import { describe, expect, it } from 'vitest';
import { LOOSE, MEMBER, shiftOn, TEMPLATE } from './fixtures.ts';
import type { ShiftTime } from './types.ts';
import { findViolations, type PeriodShift, type ViolationsInput } from './violations.ts';

let clock = 0;

/** A shift of the period with `memberIds` assigned, in the order given. */
function placed(
  date: string,
  kind: 'day' | 'evening' | 'night',
  memberIds: string[] = [MEMBER.id],
  extra: Partial<PeriodShift> = {},
): PeriodShift {
  const { id, startsAt, endsAt, categoryIds } = shiftOn(date, kind);
  return {
    id,
    startsAt,
    endsAt,
    date,
    categoryIds,
    headcount: 2,
    requiredQualificationIds: [],
    assignments: memberIds.map((memberId) => {
      clock += 1;
      return {
        id: `a-${String(clock)}`,
        memberId,
        at: clock,
        hasException: false,
        overridden: [],
      };
    }),
    ...extra,
  };
}

function run(shifts: PeriodShift[], overrides: Partial<ViolationsInput> = {}): string[] {
  const result = findViolations({
    rules: LOOSE,
    members: { [MEMBER.id]: MEMBER },
    overrides: {},
    shifts,
    adjacent: {},
    now: 0,
    ...overrides,
  });
  return result.violations.map((v) => `${v.shiftId}:${v.code}${v.ruleId ? `:${v.ruleId}` : ''}`);
}

describe('findViolations', () => {
  it('reports nothing when every assignment still fits', () => {
    expect(run([placed('2026-12-07', 'day'), placed('2026-12-09', 'night')])).toEqual([]);
  });

  it('reports the later of two assignments when the total maximum is lowered', () => {
    const first = placed('2026-12-07', 'day');
    const second = placed('2026-12-09', 'day');
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    expect(run([second, first], { rules })).toEqual([`${second.id}:TOTAL_MAX`]);
  });

  it('reports the assignment over a quota maximum, naming the quota', () => {
    const first = placed('2026-12-07', 'day');
    const second = placed('2026-12-09', 'day');
    expect(run([first, second], { rules: TEMPLATE })).toEqual([`${second.id}:QUOTA_MAX:q-day`]);
  });

  it('uses the member override: a raised maximum removes the violation', () => {
    const shifts = [placed('2026-12-07', 'day'), placed('2026-12-09', 'day')];
    const overrides = { [MEMBER.id]: { quotas: { 'q-day': { min: null, max: 2 } } } };
    expect(run(shifts, { rules: TEMPLATE, overrides })).toEqual([]);
  });

  it('reports a rest violation after restHours is raised', () => {
    const night = placed('2026-12-07', 'night'); // ends 06:00 on the 8th
    const afternoon = placed('2026-12-08', 'evening'); // starts 14:00: an 8 hour gap
    expect(run([night, afternoon])).toEqual([]);
    expect(run([night, afternoon], { rules: { ...LOOSE, restHours: 10 } })).toEqual([
      `${afternoon.id}:REST`,
    ]);
  });

  it('reports an overlap after a shift time is moved onto another shift', () => {
    const day = placed('2026-12-08', 'day');
    const moved = { ...placed('2026-12-08', 'evening'), startsAt: day.startsAt + 3_600_000 };
    expect(run([day, moved])).toEqual([`${moved.id}:OVERLAP`]);
  });

  it('reports two nights in a row once a no-consecutive rule covers them', () => {
    const rules = { ...LOOSE, restHours: 0 };
    const first = placed('2026-12-07', 'night');
    const second = placed('2026-12-08', 'night');
    expect(run([first, second], { rules })).toEqual([`${second.id}:CONSECUTIVE:nc-night`]);
    expect(run([first, second], { rules: { ...rules, noConsecutive: [] } })).toEqual([]);
  });

  it('reports a shift that became Shabbat/holiday for a member restricted from it, and a lost qualification', () => {
    const shabbat = placed('2026-12-11', 'night', [MEMBER.id], {
      categoryIds: ['night', 'shabbat'],
    });
    const patrol = placed('2026-12-08', 'day', [MEMBER.id], {
      requiredQualificationIds: ['driver'],
    });
    const members = { [MEMBER.id]: { ...MEMBER, restrictedCategoryIds: ['shabbat'] } };
    expect(run([shabbat, patrol], { members })).toEqual([
      `${shabbat.id}:RESTRICTED`,
      `${patrol.id}:NOT_QUALIFIED`,
    ]);
  });

  it('checks against the member shifts in the adjacent periods', () => {
    const firstDay = placed('2026-12-06', 'day');
    const { id, startsAt, endsAt, date, categoryIds } = shiftOn('2026-12-05', 'night');
    const previous: ShiftTime = { id, startsAt, endsAt, date, categoryIds };
    expect(run([firstDay], { adjacent: { [MEMBER.id]: [previous] } })).toEqual([
      `${firstDay.id}:REST`,
    ]);
  });

  it('does not report an assignment kept as an exception, but still counts it', () => {
    const first = placed('2026-12-07', 'day');
    const second = placed('2026-12-09', 'day');
    const third = placed('2026-12-10', 'day');
    const kept = {
      ...second,
      assignments: second.assignments.map((a) => ({ ...a, hasException: true })),
    };
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    expect(run([first, kept, third], { rules })).toEqual([`${third.id}:TOTAL_MAX`]);
  });

  it('judges each member separately and reports members in a stable order', () => {
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    const a = placed('2026-12-07', 'day', ['m-2', 'm-1']);
    const b = placed('2026-12-09', 'day', ['m-2', 'm-1']);
    const result = findViolations({
      rules,
      members: {},
      overrides: {},
      shifts: [a, b],
      adjacent: {},
      now: 0,
    });
    expect(result.violations.map((v) => `${v.memberId}:${v.shiftId}`)).toEqual([
      `m-1:${b.id}`,
      `m-2:${b.id}`,
    ]);
  });

  it('does not report again a rule an admin already confirmed when assigning', () => {
    const first = placed('2026-12-07', 'day');
    const second = placed('2026-12-09', 'day');
    const confirmed = {
      ...second,
      assignments: second.assignments.map((a) => ({
        ...a,
        overridden: [{ code: 'QUOTA_MAX' as const, ruleId: 'q-day' }],
      })),
    };
    const rules = { ...TEMPLATE, total: { min: null, max: 1 } };
    expect(run([first, confirmed], { rules })).toEqual([`${second.id}:TOTAL_MAX`]);
  });

  it('does not offer shifts that have already started, but still counts them', () => {
    const past = placed('2026-12-07', 'day');
    const future = placed('2026-12-09', 'day');
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    expect(run([past, future], { rules, now: past.startsAt })).toEqual([`${future.id}:TOTAL_MAX`]);
    expect(run([past, future], { rules, now: future.startsAt })).toEqual([]);
  });

  it('reports every rule a pair breaks: rest and two nights in a row together', () => {
    const first = placed('2026-12-07', 'night');
    const second = placed('2026-12-08', 'night');
    expect(run([first, second], { rules: { ...LOOSE, restHours: 24 } })).toEqual([
      `${second.id}:REST`,
      `${second.id}:CONSECUTIVE:nc-night`,
    ]);
  });

  it('reports the later-made assignment even when it sits on the earlier shift', () => {
    const laterShift = placed('2026-12-09', 'day');
    const earlierShift = placed('2026-12-07', 'day');
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    expect(run([earlierShift, laterShift], { rules })).toEqual([`${earlierShift.id}:TOTAL_MAX`]);
  });

  it('pins a clash on the assignment that can still be cancelled when the later-made one has started', () => {
    const future = placed('2026-12-09', 'day');
    const started = placed('2026-12-07', 'day'); // assigned after `future`, but already under way
    const rules = { ...LOOSE, total: { min: null, max: 1 } };
    expect(run([future, started], { rules, now: started.startsAt })).toEqual([
      `${future.id}:TOTAL_MAX`,
    ]);
    const evening = placed('2026-12-07', 'evening');
    const startedDay = placed('2026-12-07', 'day'); // ends as `evening` starts
    expect(
      run([evening, startedDay], { rules: { ...LOOSE, restHours: 12 }, now: startedDay.startsAt }),
    ).toEqual([`${evening.id}:REST`]);
  });

  it('matches a confirmed quota by its ID: another quota on the same assignment is still reported', () => {
    const first = placed('2026-12-07', 'day', [MEMBER.id], { categoryIds: ['day', 'shabbat'] });
    const second = placed('2026-12-09', 'day', [MEMBER.id], { categoryIds: ['day', 'shabbat'] });
    const confirmed = {
      ...second,
      assignments: second.assignments.map((a) => ({
        ...a,
        overridden: [{ code: 'QUOTA_MAX' as const, ruleId: 'q-day' }],
      })),
    };
    const rules = { ...TEMPLATE, total: { min: null, max: null } };
    expect(run([first, confirmed], { rules })).toEqual([`${second.id}:QUOTA_MAX:q-shabbat`]);
  });

  it('copes with a member ID that is also the name of an object method', () => {
    expect(run([placed('2026-12-07', 'day', ['toString'])], { members: {} })).toEqual([]);
  });

  it('lists shifts with more people than places separately, removing nobody', () => {
    const crowded = placed('2026-12-07', 'day', ['m-1', 'm-2', 'm-3'], { headcount: 2 });
    const result = findViolations({
      rules: LOOSE,
      members: {},
      overrides: {},
      shifts: [crowded],
      adjacent: {},
      now: 0,
    });
    expect(result.overHeadcount).toEqual([
      {
        shiftId: crowded.id,
        assigned: 3,
        headcount: 2,
        assignmentIds: crowded.assignments.map((assignment) => assignment.id),
      },
    ]);
    expect(result.violations).toEqual([]);
    const afterStart = findViolations({
      rules: LOOSE,
      members: {},
      overrides: {},
      shifts: [crowded],
      adjacent: {},
      now: crowded.startsAt,
    });
    expect(afterStart.overHeadcount).toEqual([]);
  });
});
