import {
  instantOf,
  type Assignment,
  type Period,
  type ShiftDoc,
  type SwapDoc,
} from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import type { AdminPeriodData } from '../overview/useAdminPeriod.ts';
import { reportView } from './reportData.ts';

const TZ = 'Asia/Jerusalem';

const assignment = (memberId: string, displayName: string): Assignment => ({
  id: `a-${memberId}`,
  memberId,
  displayName,
  source: 'pick',
  stageId: null,
  round: null,
  at: 0,
  by: memberId,
});

function shift(id: string, date: string, assignments: Assignment[] = []) {
  const data: ShiftDoc = {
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
    assignments,
    assignedMemberIds: assignments.map((item) => item.memberId),
    note: null,
  };
  return { id, data };
}

const member = (id: string, name: string): AdminPeriodData['members'][number] =>
  ({ id, data: { displayName: name } }) as AdminPeriodData['members'][number];

const period = {
  rules: {
    v: 1,
    total: { min: 1, max: 2 },
    quotas: [],
    restHours: 8,
    noConsecutive: [],
  },
} as unknown as Period;

const swap = (data: Partial<SwapDoc>): { id: string; data: SwapDoc } => ({
  id: 'sw',
  data: {
    type: 'exchange',
    from: { memberId: 'm-1', shiftId: 's-1', assignmentId: 'a-1' },
    to: null,
    takenBy: null,
    ...data,
  } as SwapDoc,
});

describe('reportView', () => {
  it('reports active members, and members who left only with the name on their shift', () => {
    const view = reportView(
      {
        period,
        shifts: [
          shift('s-1', '2030-03-01', [assignment('m-1', 'חבר א')]),
          shift('s-2', '2030-03-02', [assignment('m-old', 'חבר לשעבר')]),
          shift('s-3', '2030-03-03'),
        ],
        members: [member('m-1', 'חבר א'), member('m-2', 'חבר ב')],
        overrides: new Map(),
      },
      [],
    );
    expect(view.report.rows.map((row) => [row.memberId, row.status.count])).toEqual([
      ['m-1', 1],
      ['m-2', 0],
      ['m-old', 1],
    ]);
    expect(view.names.get('m-old')).toBe('חבר לשעבר');
    expect(view.report.emptyShifts).toEqual([{ shiftId: 's-3', date: '2030-03-03', missing: 1 }]);
  });

  it('counts the taker of a giveaway as its other side, and a giveaway only for its giver', () => {
    const view = reportView(
      {
        period,
        shifts: [],
        members: [member('m-1', 'א'), member('m-2', 'ב')],
        overrides: new Map(),
      },
      [
        swap({ type: 'giveaway', takenBy: 'm-2' }),
        swap({ type: 'exchange', to: { memberId: 'm-2', shiftId: 's-2', assignmentId: 'a-2' } }),
      ],
    );
    expect(view.report.rows.map((row) => [row.exchanges, row.giveaways])).toEqual([
      [1, 1],
      [1, 0],
    ]);
  });
});
