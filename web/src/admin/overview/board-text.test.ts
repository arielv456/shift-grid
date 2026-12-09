import { instantOf, type Period, type ShiftDoc } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { boardDays, shareText } from './board-text.ts';
import type { AdminPeriodData } from './useAdminPeriod.ts';

const TZ = 'Asia/Jerusalem';

const assignment = (memberId: string, displayName: string): ShiftDoc['assignments'][number] => ({
  id: `a-${memberId}`,
  memberId,
  displayName,
  source: 'pick',
  stageId: null,
  round: null,
  at: 0,
  by: 'uid',
});

function shift(
  id: string,
  date: string,
  start: string,
  end: string,
  assignments: ShiftDoc['assignments'],
): { id: string; data: ShiftDoc } {
  return {
    id,
    data: {
      v: 1,
      orgId: 'org-1',
      periodId: 'p-1',
      shiftTypeId: null,
      postId: 'post-gate',
      timeCategoryId: start === '22:00' ? 'cat-night' : 'cat-day',
      date,
      startsAt: instantOf(date, start, TZ),
      endsAt: instantOf(date, end, TZ) + (end < start ? 24 * 3600 * 1000 : 0),
      startLocal: start,
      endLocal: end,
      headcount: 2,
      categoryIds: [],
      assignments,
      assignedMemberIds: assignments.map((item) => item.memberId),
      note: null,
    },
  };
}

const post = (id: string, name: string) =>
  ({ id, data: { name } }) as AdminPeriodData['posts'][number];
const category = (id: string, name: string) =>
  ({ id, data: { name } }) as AdminPeriodData['categories'][number];

function world(shifts: { id: string; data: ShiftDoc }[]): AdminPeriodData {
  return {
    periods: [],
    periodId: 'p-1',
    period: {} as Period,
    shifts,
    isTruncated: false,
    states: new Map(),
    overrides: new Map(),
    members: [
      { id: 'm1', data: { displayName: 'Dana R.' } },
    ] as unknown as AdminPeriodData['members'],
    secrets: new Map(),
    feasibility: null,
    violations: null,
    posts: [post('post-gate', 'Gate')],
    categories: [category('cat-night', 'לילה'), category('cat-day', 'יום')],
    qualifications: [],
    adjacent: new Map(),
  };
}

describe('boardDays', () => {
  const data = world([
    shift('s3', '2030-12-11', '06:00', '14:00', []),
    shift('s2', '2030-12-10', '22:00', '06:00', [
      assignment('m1', 'Old name'),
      assignment('m9', 'Gone'),
    ]),
    shift('s1', '2030-12-10', '06:00', '14:00', [assignment('m1', 'Old name')]),
  ]);

  it('groups the shifts by day in time order, with current names and the places left', () => {
    const days = boardDays(data);
    expect(days.map((day) => day.date)).toEqual(['2030-12-10', '2030-12-11']);
    expect(days[0]?.shifts.map((item) => item.id)).toEqual(['s1', 's2']);
    expect(days[0]?.shifts[1]).toMatchObject({
      title: 'לילה 22:00–06:00',
      post: 'Gate',
      // A member who left keeps the name on the assignment.
      names: ['Dana R.', 'Gone'],
      openPlaces: 0,
    });
    expect(days[1]?.shifts[0]?.openPlaces).toBe(2);
  });

  it('writes one line per shift, naming nothing but shifts and names', () => {
    // Names are isolated so a Latin name keeps the Hebrew line's order; compare without the marks.
    const text = shareText('Org · Week', boardDays(data)).replace(/[\u2066-\u2069]/g, '');
    const lines = text.split('\n');
    expect(lines[0]).toBe('Org · Week');
    expect(lines).toContain('יום שלישי 10.12 — לילה 22:00–06:00: Dana R., Gone');
    expect(lines.at(-1)).toBe('יום רביעי 11.12 — יום 06:00–14:00: פנוי');
  });
});
