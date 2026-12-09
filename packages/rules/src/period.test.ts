import { describe, expect, it } from 'vitest';
import { TZ } from './fixtures.ts';
import {
  archiveInstant,
  datesOverlap,
  nextPeriodOf,
  nextTransitionAt,
  publishedStatusAt,
  recurrenceInstant,
  stageAt,
  stagesProblem,
} from './period.ts';
import { parseFeasibility, parseMemberState, parsePeriod, parseShift } from './schema/period.ts';
import { suggestedRules } from './schema/template.ts';
import { formatDateRange } from './time/format.ts';
import { instantOf, wallClock } from './time/zone.ts';

const at = (date: string, time: string): number => instantOf(date, time, TZ);
// A week, Sunday to Saturday, with picking from the Wednesday before until the Friday before.
const WEEK = { startDate: '2026-12-06', endDate: '2026-12-12' };
const STAGES = [
  { id: 's1', startsAt: at('2026-12-02', '20:00'), endsAt: at('2026-12-03', '20:00') },
  { id: 's2', startsAt: at('2026-12-04', '08:00'), endsAt: at('2026-12-04', '12:00') },
];
const period = { ...WEEK, stages: STAGES };

describe('period status from the clock', () => {
  it.each([
    ['before the first stage', at('2026-12-02', '19:59'), 'scheduled'],
    ['exactly at the first stage start', at('2026-12-02', '20:00'), 'active'],
    ['between two stages', at('2026-12-03', '22:00'), 'active'],
    ['exactly at the last stage end', at('2026-12-04', '12:00'), 'closed'],
    ['on the last date', at('2026-12-12', '23:59'), 'closed'],
    ['at 00:00 on the day after the last date', at('2026-12-13', '00:00'), 'archived'],
  ])('is %s → %s', (_when, now, status) => {
    expect(publishedStatusAt(period, TZ, now)).toBe(status);
  });

  it('treats a period with no stages as closed until it is archived', () => {
    const bare = { ...WEEK, stages: [] };
    expect(publishedStatusAt(bare, TZ, at('2026-12-01', '00:00'))).toBe('closed');
    expect(publishedStatusAt(bare, TZ, at('2026-12-13', '00:00'))).toBe('archived');
  });

  it('names the running stage, and none between stages', () => {
    expect(stageAt(STAGES, at('2026-12-02', '20:00'))?.id).toBe('s1');
    expect(stageAt(STAGES, at('2026-12-03', '20:00'))).toBeNull();
    expect(stageAt(STAGES, at('2026-12-04', '11:59'))?.id).toBe('s2');
  });
});

describe('the next moment the dispatcher is needed', () => {
  const plain = { ...period, recurrenceDaysBefore: null };

  it('walks through every stage start and end, then the archive, then nothing', () => {
    const moments: number[] = [];
    let now = at('2026-12-01', '00:00');
    for (;;) {
      const next = nextTransitionAt(plain, TZ, now);
      if (next === null) break;
      moments.push(next);
      now = next;
    }
    expect(moments).toEqual([
      STAGES[0]?.startsAt,
      STAGES[0]?.endsAt,
      STAGES[1]?.startsAt,
      STAGES[1]?.endsAt,
      archiveInstant('2026-12-12', TZ),
    ]);
  });

  it('includes the day a recurring period makes its successor', () => {
    const recurring = { ...period, recurrenceDaysBefore: 5 };
    const due = recurrenceInstant(recurring, 5, TZ);
    expect(wallClock(due, TZ)).toEqual({ date: '2026-12-07', time: '00:00' });
    expect(nextTransitionAt(recurring, TZ, at('2026-12-05', '00:00'))).toBe(due);
    expect(nextTransitionAt(plain, TZ, at('2026-12-05', '00:00'))).toBe(
      archiveInstant('2026-12-12', TZ),
    );
  });
});

describe('stages of a period', () => {
  it('accepts stages in order, touching or apart, and no stages at all', () => {
    expect(stagesProblem(STAGES)).toBeNull();
    expect(stagesProblem([])).toBeNull();
    const touching = [
      STAGES[0],
      { id: 's3', startsAt: STAGES[0]?.endsAt ?? 0, endsAt: at('2026-12-03', '23:00') },
    ];
    expect(stagesProblem(touching.filter((stage) => stage !== undefined))).toBeNull();
  });

  it('refuses stages that overlap or are out of order, one with no length, and a repeated ID', () => {
    const [first, second] = STAGES;
    if (!first || !second) throw new Error('fixture');
    expect(stagesProblem([second, first])).toBe('STAGE_ORDER');
    expect(stagesProblem([first, { ...second, startsAt: first.endsAt - 1 }])).toBe('STAGE_ORDER');
    expect(stagesProblem([{ ...first, endsAt: first.startsAt }])).toBe('STAGE_EMPTY');
    expect(stagesProblem([first, { ...second, id: 's1' }])).toBe('STAGE_DUPLICATE');
  });
});

describe('periods of one org never overlap', () => {
  it('sees a shared date, including a shared end', () => {
    expect(datesOverlap(WEEK, { startDate: '2026-12-12', endDate: '2026-12-18' })).toBe(true);
    expect(datesOverlap(WEEK, { startDate: '2026-12-13', endDate: '2026-12-19' })).toBe(false);
    expect(datesOverlap(WEEK, { startDate: '2026-11-29', endDate: '2026-12-05' })).toBe(false);
    expect(datesOverlap(WEEK, { startDate: '2026-12-01', endDate: '2026-12-31' })).toBe(true);
  });
});

describe('the next period of a recurring one', () => {
  it('has the same length, right after, with stages on the same weekday and hour', () => {
    const next = nextPeriodOf(period, TZ);
    expect(next).toMatchObject({ startDate: '2026-12-13', endDate: '2026-12-19' });
    expect(next.stages.map((stage) => wallClock(stage.startsAt, TZ))).toEqual([
      { date: '2026-12-09', time: '20:00' },
      { date: '2026-12-11', time: '08:00' },
    ]);
    expect(next.stages.map((stage) => stage.id)).toEqual(['s1', 's2']);
  });

  it('keeps "Sunday 20:00" across each Israeli clock change', () => {
    // 2026: clocks change on 27.3 and 25.10; 2027: 26.3 and 31.10.
    for (const sunday of ['2026-03-22', '2026-10-18', '2027-03-21', '2027-10-24']) {
      const weekly = {
        startDate: sunday,
        endDate: sunday,
        stages: [{ id: 's', startsAt: at(sunday, '20:00'), endsAt: at(sunday, '22:00') }],
      };
      const seven = {
        ...weekly,
        endDate: wallClock(at(sunday, '12:00') + 6 * 86_400_000, TZ).date,
      };
      const next = nextPeriodOf(seven, TZ);
      expect(next.stages.map((stage) => wallClock(stage.startsAt, TZ).time)).toEqual(['20:00']);
      expect(next.stages.map((stage) => wallClock(stage.endsAt, TZ).time)).toEqual(['22:00']);
    }
  });
});

describe('date ranges as text', () => {
  it('names the month once when both ends share it, with an en dash and no spaces', () => {
    expect(formatDateRange('2026-12-06', '2026-12-12', 'en')).toBe('December 6–12');
    expect(formatDateRange('2026-12-06', '2026-12-12')).toMatch(/^6–12 /);
    expect(formatDateRange('2026-11-29', '2026-12-05')).toMatch(/^29 \S+–5 \S+$/);
    expect(formatDateRange('2026-12-06', '2026-12-06')).toMatch(/^6 \S+$/);
  });
});

describe('period documents', () => {
  const rules = suggestedRules(
    { day: 'c-day', evening: 'c-eve', night: 'c-night', shabbatHoliday: 'c-holy' },
    { day: 'day', eveningOrNight: 'evening or night', shabbatHoliday: 'holy' },
  );
  const stored = {
    v: 1,
    orgId: 'o',
    name: 'Week',
    ...WEEK,
    status: 'draft',
    createdAt: 1,
    createdBy: 'uid',
    publishedAt: null,
    closedAt: null,
    rules,
    stages: [
      { v: 1, id: 's1', method: 'open', startsAt: 1, endsAt: 2, params: { perMemberCap: null } },
      { v: 1, id: 's2', method: 'auto', startsAt: 3, endsAt: 4, params: { scope: 'empty' } },
    ],
    configVersion: 0,
    feasibilityOk: false,
    recurrence: { enabled: true, createDaysBefore: 5, autoPublish: false },
    nextTransitionAt: null,
    nextPeriodId: null,
    prevPeriodId: null,
    places: 0,
  };

  it('parses a period with stages of different methods', () => {
    expect(parsePeriod(stored).stages.map((stage) => stage.method)).toEqual(['open', 'auto']);
  });

  it('refuses a stage whose params belong to another method, and an unknown status', () => {
    const wrong = { ...stored.stages[0], method: 'rounds' };
    expect(() => parsePeriod({ ...stored, stages: [wrong] })).toThrow();
    expect(() => parsePeriod({ ...stored, status: 'published' })).toThrow();
  });

  it('parses a shift with an assignment, a member state and a feasibility result', () => {
    const shift = parseShift({
      v: 1,
      orgId: 'o',
      periodId: 'p',
      shiftTypeId: null,
      postId: 'post',
      timeCategoryId: 'c-night',
      date: '2026-12-06',
      startsAt: 10,
      endsAt: 20,
      startLocal: '22:00',
      endLocal: '06:00',
      headcount: 2,
      categoryIds: ['c-night'],
      assignments: [
        {
          id: 'a1',
          memberId: 'm1',
          displayName: 'Test One',
          source: 'admin',
          stageId: null,
          round: null,
          at: 5,
          by: 'uid',
        },
      ],
      assignedMemberIds: ['m1'],
      note: null,
    });
    expect(shift.assignments).toHaveLength(1);
    expect(() => parseShift({ ...shift, headcount: 0 })).toThrow();
    expect(
      parseMemberState({
        v: 1,
        orgId: 'o',
        items: [],
        complete: false,
        missing: [{ ruleId: 'total', deficit: 2 }],
        updatedAt: 1,
      }).missing,
    ).toHaveLength(1);
    const feasibility = parseFeasibility({
      v: 1,
      orgId: 'o',
      checkedAt: 1,
      ok: false,
      issues: [{ code: 'TOTAL_SUPPLY', severity: 'error', params: { needed: 4, offered: 2 } }],
    });
    expect(feasibility.issues[0]?.code).toBe('TOTAL_SUPPLY');
    expect(() =>
      parseFeasibility({
        ...feasibility,
        issues: [{ code: 'NOPE', severity: 'error', params: {} }],
      }),
    ).toThrow();
  });
});
