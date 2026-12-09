import {
  instantOf,
  suggestedRules,
  type Period,
  type PeriodStatus,
  type ShiftDoc,
} from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import {
  emptySoon,
  isMemberStage,
  isRunning,
  missingSteps,
  periodsThatMatter,
} from './dashboard.ts';

const TZ = 'Asia/Jerusalem';
const NOW = instantOf('2030-01-08', '12:00', TZ);
const RULES = suggestedRules(
  { day: 'c-day', evening: 'c-eve', night: 'c-night', shabbatHoliday: 'c-holy' },
  { day: 'day', eveningOrNight: 'evening or night', shabbatHoliday: 'holy' },
);

function period(id: string, startDate: string, endDate: string, status: PeriodStatus) {
  const stageEnd = instantOf(endDate, '20:00', TZ);
  const data: Period = {
    v: 1,
    orgId: 'org-1',
    name: id,
    startDate,
    endDate,
    status,
    createdAt: 1,
    createdBy: 'uid-1',
    publishedAt: status === 'draft' ? null : 1,
    closedAt: null,
    rules: RULES,
    stages: [
      {
        v: 1,
        id: 's1',
        method: 'open',
        startsAt: instantOf(startDate, '08:00', TZ) - 7 * 86_400_000,
        endsAt: stageEnd,
        params: { perMemberCap: null },
      },
    ],
    configVersion: 0,
    feasibilityOk: status !== 'draft',
    recurrence: null,
    recurredAt: null,
    nextTransitionAt: null,
    nextPeriodId: null,
    prevPeriodId: null,
    places: 0,
    taken: 0,
  };
  return { id, data };
}

function shift(id: string, startsAt: number, assigned: number, headcount = 1) {
  const data: ShiftDoc = {
    v: 1,
    orgId: 'org-1',
    periodId: 'p-1',
    shiftTypeId: null,
    postId: 'post-1',
    timeCategoryId: 'c-night',
    date: '2030-01-08',
    startsAt,
    endsAt: startsAt + 3_600_000,
    startLocal: '22:00',
    endLocal: '23:00',
    headcount,
    categoryIds: [],
    assignments: [],
    assignedMemberIds: Array.from({ length: assigned }, (_, index) => `m-${String(index)}`),
    note: null,
  };
  return { id, data };
}

describe('periodsThatMatter', () => {
  it('keeps published periods not yet archived, earliest first, and the newest drafts', () => {
    const periods = [
      period('draft-new', '2030-01-20', '2030-01-26', 'draft'),
      period('next', '2030-01-13', '2030-01-19', 'scheduled'),
      period('now', '2030-01-06', '2030-01-12', 'active'),
      period('old', '2029-12-30', '2030-01-05', 'closed'),
      period('draft-old', '2029-12-23', '2029-12-29', 'draft'),
    ];
    const found = periodsThatMatter(periods, TZ, NOW);
    expect(found.live.map((item) => item.id)).toEqual(['now', 'next']);
    expect(found.drafts.map((item) => item.id)).toEqual(['draft-new', 'draft-old']);
  });

  it('shows at most three published periods and two drafts', () => {
    const periods = [
      ...['a', 'b', 'c', 'd'].map((id, index) =>
        period(id, `2030-02-0${String(index + 1)}`, '2030-02-20', 'scheduled'),
      ),
      ...['x', 'y', 'z'].map((id) => period(id, '2030-03-01', '2030-03-07', 'draft')),
    ];
    const found = periodsThatMatter(periods, TZ, NOW);
    expect(found.live.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(found.drafts).toHaveLength(2);
  });
});

describe('emptySoon', () => {
  it('lists open shifts of the next 48 hours, soonest first, and counts the later ones', () => {
    const hour = 3_600_000;
    const shifts = [
      shift('later', NOW + 50 * hour, 0),
      shift('second', NOW + 30 * hour, 0),
      shift('full', NOW + 2 * hour, 1),
      shift('first', NOW + 2 * hour, 1, 2),
      shift('past', NOW - hour, 0),
    ];
    const found = emptySoon(shifts, NOW);
    expect(found.soon.map((item) => item.id)).toEqual(['first', 'second']);
    expect(found.later).toBe(1);
  });
});

describe('the dashboard cards', () => {
  it('counts a draft step as missing for no shifts, no stage and a failed check', () => {
    const draft = period('d', '2030-01-20', '2030-01-26', 'draft').data;
    expect(missingSteps(draft, 0)).toBe(2);
    expect(missingSteps({ ...draft, stages: [] }, 5)).toBe(2);
    expect(missingSteps({ ...draft, feasibilityOk: true }, 5)).toBe(0);
  });

  it('marks picking and preferences as member stages, and a running period by its dates', () => {
    expect(isMemberStage({ kind: 'preferences', endsAt: NOW })).toBe(true);
    expect(isMemberStage({ kind: 'assigning' })).toBe(false);
    const now = period('now', '2030-01-06', '2030-01-12', 'active').data;
    expect(isRunning(now, '2030-01-12')).toBe(true);
    expect(isRunning(now, '2030-01-13')).toBe(false);
  });
});
