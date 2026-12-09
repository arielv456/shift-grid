import { instantOf, type BoardStatus, type ShiftDoc } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { closedPlaces } from './board.ts';

const TZ = 'Asia/Jerusalem';

const shift = (headcount: number, assigned: string[]): ShiftDoc => ({
  v: 1,
  orgId: 'org-1',
  periodId: 'p-1',
  shiftTypeId: null,
  postId: 'post-gate',
  timeCategoryId: 'cat-night',
  date: '2030-01-05',
  startsAt: instantOf('2030-01-05', '22:00', TZ),
  endsAt: instantOf('2030-01-06', '06:00', TZ),
  startLocal: '22:00',
  endLocal: '06:00',
  headcount,
  categoryIds: ['cat-night'],
  assignments: [],
  assignedMemberIds: assigned,
  note: null,
});

const blocked = (code: string): BoardStatus =>
  ({ kind: 'blocked', failure: { code, params: {} } }) as BoardStatus;

describe('the board while picking is closed', () => {
  it('shows the places left instead of repeating that the window is closed', () => {
    expect(closedPlaces(blocked('PERIOD_CLOSED'), shift(2, []))).toBe(2);
    expect(closedPlaces(blocked('PERIOD_CLOSED'), shift(2, ['m-1']))).toBe(1);
  });

  it('keeps the reason when no place is left or another rule blocks the pick', () => {
    expect(closedPlaces(blocked('PERIOD_CLOSED'), shift(1, ['m-1']))).toBeNull();
    expect(closedPlaces(blocked('REST'), shift(2, []))).toBeNull();
    expect(closedPlaces({ kind: 'free', left: 2 }, shift(2, []))).toBeNull();
  });
});
