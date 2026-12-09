import { instantOf, type LocalTime, type ShiftDoc } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';

import {
  fitsRoster,
  rosterOf,
  shortHours,
  weekSlots,
  type Roster,
  type RosterRow,
} from './roster.ts';

const TZ = 'Asia/Jerusalem';

type ShiftInput = {
  date: string;
  category: string | null;
  start: LocalTime;
  end: LocalTime;
  post?: string;
  tags?: string[];
};

function shift({
  date,
  category,
  start,
  end,
  post = 'post-gate',
  tags = [],
}: ShiftInput): ShiftDoc {
  return {
    v: 1,
    orgId: 'org-1',
    periodId: 'p-1',
    shiftTypeId: null,
    postId: post,
    timeCategoryId: category,
    date,
    startsAt: instantOf(date, start, TZ),
    endsAt: instantOf(date, end, TZ),
    startLocal: start,
    endLocal: end,
    headcount: 1,
    categoryIds: category === null ? tags : [category, ...tags],
    assignments: [],
    assignedMemberIds: [],
    note: null,
  };
}

const row = (input: ShiftInput): RosterRow => ({
  item: { id: `${input.date}-${input.category ?? 'none'}-${input.start}`, data: shift(input) },
});

const day = (date: string, tags: string[] = []): RosterRow[] => [
  row({ date, category: 'cat-night', start: '22:00', end: '06:00', tags }),
  row({ date, category: 'cat-day', start: '06:00', end: '14:00' }),
  row({ date, category: 'cat-evening', start: '14:00', end: '22:00', tags }),
];

const daysOf = (roster: Roster | null) => roster?.weeks.flatMap((week) => week.days);

describe('the roster sheet', () => {
  it('splits a month-long period into weeks that start on Sunday', () => {
    // 2030-01-01 is a Tuesday; January 2030 spans five weeks from Sunday 2029-12-30.
    const dates = Array.from(
      { length: 31 },
      (_, index) => `2030-01-${String(index + 1).padStart(2, '0')}`,
    );
    const rows = dates.flatMap((date) => day(date));
    const weeks = rosterOf(rows, rows)?.weeks ?? [];
    expect(weeks.map((week) => week.start)).toEqual([
      '2029-12-30',
      '2030-01-06',
      '2030-01-13',
      '2030-01-20',
      '2030-01-27',
    ]);
    expect(weeks.map((week) => week.days.length)).toEqual([5, 7, 7, 7, 5]);
    // On a desktop each week keeps seven columns: the first starts on Tuesday, the last ends on Thursday.
    const slots = (index: number) => weekSlots(weeks[index] ?? { start: '', days: [] });
    expect(slots(0).map((slot) => slot?.date ?? null)).toEqual([
      null,
      null,
      '2030-01-01',
      '2030-01-02',
      '2030-01-03',
      '2030-01-04',
      '2030-01-05',
    ]);
    expect(slots(4).filter((slot) => slot === null)).toHaveLength(2);
  });

  it('puts a day in each row and orders the time categories from morning to night', () => {
    const rows = [...day('2030-01-06'), ...day('2030-01-05')];
    const roster = rosterOf(rows, rows);
    expect(roster?.columns.map((column) => column.categoryId)).toEqual([
      'cat-day',
      'cat-evening',
      'cat-night',
    ]);
    expect(roster?.columns.map((column) => column.part)).toEqual(['day', 'evening', 'night']);
    expect(daysOf(roster)?.map((item) => item.date)).toEqual(['2030-01-05', '2030-01-06']);
    expect(daysOf(roster)?.[0]?.cells.map((cell) => cell?.item.data.startLocal)).toEqual([
      '06:00',
      '14:00',
      '22:00',
    ]);
  });

  it('shows the hours once in the header when the whole column shares them', () => {
    const rows = [...day('2030-01-05'), ...day('2030-01-06')];
    expect(rosterOf(rows, rows)?.columns[0]?.hours).toBe('06:00–14:00');
  });

  it('leaves the hours to each cell when a column has shifts of different hours', () => {
    const rows = [
      row({ date: '2030-01-05', category: 'cat-day', start: '06:00', end: '14:00' }),
      row({ date: '2030-01-06', category: 'cat-day', start: '07:00', end: '15:00' }),
    ];
    expect(rosterOf(rows, rows)?.columns[0]?.hours).toBeNull();
  });

  it('empties the cells a filter hides and drops a day with nothing left', () => {
    const rows = [...day('2030-01-05'), ...day('2030-01-06')];
    const visible = rows.filter(
      ({ item }) => item.data.date === '2030-01-06' && item.data.startLocal !== '06:00',
    );
    const roster = rosterOf(rows, visible);
    expect(daysOf(roster)?.map((item) => item.date)).toEqual(['2030-01-06']);
    expect(daysOf(roster)?.[0]?.cells[0]).toBeNull();
    expect(daysOf(roster)?.[0]?.cells[1]).not.toBeNull();
  });

  it('marks a day with a tag only when every shift that day carries it', () => {
    const friday = day('2030-01-04', ['cat-holy']);
    // Friday's day shift is before Shabbat; on Saturday every shift carries the tag.
    const saturday = [
      row({
        date: '2030-01-05',
        category: 'cat-day',
        start: '06:00',
        end: '14:00',
        tags: ['cat-holy'],
      }),
      row({
        date: '2030-01-05',
        category: 'cat-evening',
        start: '14:00',
        end: '22:00',
        tags: ['cat-holy'],
      }),
    ];
    const rows = [...friday, ...saturday];
    const roster = rosterOf(rows, rows);
    expect(daysOf(roster)?.[0]?.sharedTagIds).toEqual([]);
    expect(daysOf(roster)?.[1]?.sharedTagIds).toEqual(['cat-holy']);
  });

  it('falls back to the list for several posts, two shifts of a category a day, or none at all', () => {
    const twoPosts = [
      shift({ date: '2030-01-05', category: 'cat-day', start: '06:00', end: '14:00' }),
      shift({
        date: '2030-01-05',
        category: 'cat-evening',
        start: '14:00',
        end: '22:00',
        post: 'post-patrol',
      }),
    ];
    const twoADay = [
      shift({ date: '2030-01-05', category: 'cat-day', start: '06:00', end: '10:00' }),
      shift({ date: '2030-01-05', category: 'cat-day', start: '10:00', end: '14:00' }),
    ];
    const noCategory = [
      shift({ date: '2030-01-05', category: null, start: '06:00', end: '14:00' }),
    ];
    expect(fitsRoster(twoPosts)).toBe(false);
    expect(fitsRoster(twoADay)).toBe(false);
    expect(fitsRoster(noCategory)).toBe(false);
    expect(fitsRoster([])).toBe(false);
    expect(rosterOf([], [])).toBeNull();
  });
});

describe('shortHours (proposal 2026-12-roster, a phone column header)', () => {
  it('drops the minutes when both ends are on the hour', () => {
    expect(shortHours('06:00–14:00')).toBe('06–14');
  });

  it('keeps a range with minutes as it is', () => {
    expect(shortHours('06:30–14:00')).toBe('06:30–14:00');
  });
});
