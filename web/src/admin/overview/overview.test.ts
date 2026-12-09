import {
  instantOf,
  type FeasibilityDoc,
  type MemberStateDoc,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import {
  candidatesFor,
  headlineIssue,
  keptExceptions,
  mostOpenCategory,
  notCompleted,
  remindable,
  staffing,
  weekOf,
  weekStarts,
} from './overview.ts';
import type { AdminPeriodData } from './useAdminPeriod.ts';

const TZ = 'Asia/Jerusalem';
const NOW = instantOf('2030-01-01', '12:00', TZ);

function shift(
  id: string,
  date: string,
  extra: Partial<ShiftDoc> = {},
): { id: string; data: ShiftDoc } {
  return {
    id,
    data: {
      v: 1,
      orgId: 'org-1',
      periodId: 'p-1',
      shiftTypeId: null,
      postId: 'post-gate',
      timeCategoryId: 'cat-night',
      date,
      startsAt: instantOf(date, '22:00', TZ),
      endsAt: instantOf(date, '23:30', TZ),
      startLocal: '22:00',
      endLocal: '23:30',
      headcount: 1,
      categoryIds: ['cat-night'],
      assignments: [],
      assignedMemberIds: [],
      note: null,
      ...extra,
    },
  };
}

function state(items: { shiftId: string; date: string }[], complete: boolean): MemberStateDoc {
  return {
    v: 1,
    orgId: 'org-1',
    items: items.map(({ shiftId, date }) => ({
      assignmentId: `a-${shiftId}`,
      shiftId,
      startsAt: instantOf(date, '22:00', TZ),
      endsAt: instantOf(date, '23:30', TZ),
      date,
      categoryIds: ['cat-night'],
      stageId: null,
      round: null,
      source: 'pick',
    })),
    complete,
    missing: complete ? [] : [{ ruleId: 'total', deficit: 1 }],
    updatedAt: NOW,
  };
}

const member = (id: string, name: string): AdminPeriodData['members'][number] =>
  ({ id, data: { displayName: name } }) as AdminPeriodData['members'][number];

function world(extra: Partial<AdminPeriodData> = {}): AdminPeriodData {
  return {
    periods: [],
    periodId: 'p-1',
    period: {
      rules: { v: 1, total: { min: 2, max: 2 }, quotas: [], restHours: 0, noConsecutive: [] },
    } as unknown as Period,
    shifts: [],
    isTruncated: false,
    states: new Map(),
    overrides: new Map(),
    members: [],
    secrets: new Map(),
    feasibility: null,
    violations: null,
    posts: [],
    categories: [],
    qualifications: [],
    adjacent: new Map(),
    ...extra,
  };
}

describe('the overview counts', () => {
  it('counts fully staffed shifts and lists the ones with a place left', () => {
    const full = shift('s-full', '2030-01-06', { assignedMemberIds: ['m-1'] });
    const half = shift('s-half', '2030-01-06', { headcount: 2, assignedMemberIds: ['m-2'] });
    const empty = shift('s-empty', '2030-01-07', { timeCategoryId: 'cat-day' });
    const result = staffing([full, half, empty]);
    expect(result).toMatchObject({ staffed: 1, total: 3 });
    expect(result.open.map((item) => item.id)).toEqual(['s-half', 's-empty']);
    expect(mostOpenCategory(result.open)).toEqual({ categoryId: 'cat-night', count: 1 });
    expect(mostOpenCategory([])).toBeNull();
  });

  it('lists members not complete, a member with no state included, and leaves out the complete', () => {
    const data = world({
      members: [member('m-1', 'Avi'), member('m-2', 'Bina'), member('m-3', 'Gal')],
      states: new Map([
        ['m-1', state([{ shiftId: 's-1', date: '2030-01-06' }], false)],
        [
          'm-2',
          state(
            [
              { shiftId: 's-2', date: '2030-01-06' },
              { shiftId: 's-3', date: '2030-01-07' },
            ],
            true,
          ),
        ],
      ]),
    });
    const missingOne = [{ ruleId: 'total', deficit: 1 }];
    const missingTwo = [{ ruleId: 'total', deficit: 2 }];
    expect(notCompleted(data)).toEqual([
      { memberId: 'm-1', name: 'Avi', count: 1, missing: missingOne, hasAccount: true },
      { memberId: 'm-3', name: 'Gal', count: 0, missing: missingTwo, hasAccount: true },
    ]);
  });

  it('marks a no-login member, who stays listed but is left out of reminders', () => {
    const noLogin = { id: 'm-2', data: { displayName: 'Bina', uid: null } };
    const data = world({
      members: [member('m-1', 'Avi'), noLogin as AdminPeriodData['members'][number]],
    });
    const pending = notCompleted(data);
    expect(pending.map((item) => [item.memberId, item.hasAccount])).toEqual([
      ['m-1', true],
      ['m-2', false],
    ]);
    expect(remindable(pending).map((item) => item.memberId)).toEqual(['m-1']);
  });

  it('counts a member with no state and no minimum as complete', () => {
    const data = world({
      members: [member('m-1', 'Avi')],
      overrides: new Map([['m-1', { total: { min: 0, max: 2 } }]]),
    });
    expect(notCompleted(data)).toEqual([]);
  });
});

describe('who can fill a gap', () => {
  it('ranks members with the same check as the server, an exempt member as not eligible', () => {
    const gap = shift('s-gap', '2030-01-08');
    const data = world({
      shifts: [gap],
      members: [member('m-1', 'Avi'), member('m-2', 'Bina'), member('m-3', 'Gal')],
      states: new Map([['m-1', state([{ shiftId: 's-1', date: '2030-01-06' }], false)]]),
      secrets: new Map([
        [
          'm-3',
          {
            v: 1,
            orgId: 'org-1',
            email: null,
            phone: null,
            restrictionCategoryIds: ['cat-night'],
            qualificationIds: [],
            notificationPrefs: {},
          },
        ],
      ]),
    });
    const ranking = candidatesFor(data, gap, NOW);
    expect(ranking.eligible.map((item) => item.memberId)).toEqual(['m-2', 'm-1']);
    expect(ranking.notEligible.map((item) => [item.memberId, item.warnings[0]?.code])).toEqual([
      ['m-3', 'RESTRICTED'],
    ]);
  });

  it('counts a shift in the neighbouring period', () => {
    const gap = shift('s-gap', '2030-01-12');
    const data = world({
      shifts: [gap],
      members: [member('m-1', 'Avi')],
      adjacent: new Map([
        [
          'm-1',
          [
            {
              id: 'next-1',
              startsAt: instantOf('2030-01-12', '23:00', TZ),
              endsAt: instantOf('2030-01-13', '06:00', TZ),
              date: '2030-01-12',
              categoryIds: ['cat-night'],
            },
          ],
        ],
      ]),
    });
    expect(candidatesFor(data, gap, NOW).notEligible[0]?.warnings[0]?.code).toBe('OVERLAP');
  });
});

describe('kept exceptions', () => {
  it('keeps the entries whose assignment is still on the shift', () => {
    const kept = shift('s-1', '2030-01-06', {
      assignments: [
        {
          id: 'a-1',
          memberId: 'm-1',
          displayName: 'Avi',
          source: 'pick',
          stageId: null,
          round: null,
          at: NOW,
          by: 'u-1',
        },
      ],
      assignedMemberIds: ['m-1'],
    });
    const data = world({
      shifts: [kept],
      violations: {
        v: 1,
        orgId: 'org-1',
        checkedAt: NOW,
        violations: [],
        overHeadcount: [],
        exceptions: [
          {
            shiftId: 's-1',
            assignmentId: 'a-1',
            memberId: 'm-1',
            overriddenRules: [{ code: 'REST' }],
          },
          { shiftId: 's-1', assignmentId: 'a-gone', memberId: 'm-2', overriddenRules: [] },
          { shiftId: 's-deleted', assignmentId: 'a-3', memberId: 'm-3', overriddenRules: [] },
        ],
      },
    });
    expect(keptExceptions(data).map((item) => [item.assignmentId, item.name])).toEqual([
      ['a-1', 'Avi'],
    ]);
  });
});

describe('the feasibility fact in words', () => {
  const issue = (code: string, severity: 'error' | 'warning') =>
    ({ code, severity, params: {} }) as FeasibilityDoc['issues'][number];

  it('tells the first error, else "will stay empty", and counts the rest', () => {
    const empty = issue('WILL_STAY_EMPTY', 'warning');
    const quota = issue('QUOTA_SUPPLY', 'warning');
    const noQualified = issue('NO_QUALIFIED', 'error');
    expect(headlineIssue([quota, empty])).toEqual({ issue: empty, more: 1 });
    expect(headlineIssue([quota, empty, noQualified])).toEqual({ issue: noQualified, more: 2 });
  });

  it('tells none when only lesser warnings are left', () => {
    expect(headlineIssue([issue('QUOTA_SUPPLY', 'warning')])).toBeNull();
    expect(headlineIssue([])).toBeNull();
  });
});

describe('week paging', () => {
  it('starts each week on Sunday and covers the whole period', () => {
    // 2030-01-08 is a Tuesday.
    expect(weekStarts('2030-01-08', '2030-01-20')).toEqual([
      '2030-01-06',
      '2030-01-13',
      '2030-01-20',
    ]);
  });

  it('opens on the week with today, else the first week', () => {
    const weeks = ['2030-01-06', '2030-01-13'];
    expect(weekOf(weeks, '2030-01-15')).toBe('2030-01-13');
    expect(weekOf(weeks, '2029-12-30')).toBe('2030-01-06');
    expect(weekOf(weeks, '2030-02-01')).toBe('2030-01-13');
  });
});
