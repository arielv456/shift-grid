import { describe, expect, it } from 'vitest';
import { dayPartOf, shiftTimeOn, shiftTimesInPeriod } from './shift-times.ts';
import { wallClock } from './zone.ts';

const TZ = 'Asia/Jerusalem';
const NIGHT = { startLocal: '22:00', endLocal: '06:00' };
const hours = (shift: { startsAt: number; endsAt: number }): number =>
  (shift.endsAt - shift.startsAt) / 3_600_000;

describe('shiftTimeOn', () => {
  it('ends a night shift on the next day and keeps its date as the start date', () => {
    const shift = shiftTimeOn('2026-12-10', NIGHT, TZ);
    expect(shift.date).toBe('2026-12-10');
    expect(wallClock(shift.startsAt, TZ)).toEqual({ date: '2026-12-10', time: '22:00' });
    expect(wallClock(shift.endsAt, TZ)).toEqual({ date: '2026-12-11', time: '06:00' });
    expect(hours(shift)).toBe(8);
  });

  it('ends a day shift on the same day', () => {
    const shift = shiftTimeOn('2026-12-10', { startLocal: '06:00', endLocal: '14:00' }, TZ);
    expect(wallClock(shift.endsAt, TZ)).toEqual({ date: '2026-12-10', time: '14:00' });
  });

  it('treats equal start and end as a full day', () => {
    expect(hours(shiftTimeOn('2026-12-10', { startLocal: '08:00', endLocal: '08:00' }, TZ))).toBe(
      24,
    );
  });

  it.each([
    ['2026-03-26', 7],
    ['2026-10-24', 9],
    ['2027-03-25', 7],
    ['2027-10-30', 9],
  ])('keeps 22:00–06:00 on the wall clock on the DST night of %s (%i real hours)', (date, real) => {
    const shift = shiftTimeOn(date, NIGHT, TZ);
    expect(wallClock(shift.startsAt, TZ).time).toBe('22:00');
    expect(wallClock(shift.endsAt, TZ).time).toBe('06:00');
    expect(hours(shift)).toBe(real);
  });

  it('refuses a shift whose two hours both fall in the skipped hour of a clock change', () => {
    expect(() => shiftTimeOn('2026-03-27', { startLocal: '02:00', endLocal: '02:30' }, TZ)).toThrow(
      'has no length',
    );
  });

  it('copies the local hours onto the shift', () => {
    expect(shiftTimeOn('2026-12-10', NIGHT, TZ)).toMatchObject(NIGHT);
  });
});

describe('shiftTimesInPeriod', () => {
  it('creates a shift on every chosen weekday of the period, both ends included', () => {
    const period = { startDate: '2026-12-06', endDate: '2026-12-12' }; // Sunday to Saturday
    const all = shiftTimesInPeriod(period, { ...NIGHT, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] }, TZ);
    expect(all.map((s) => s.date)).toEqual([
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);
    const weekend = shiftTimesInPeriod(period, { ...NIGHT, daysOfWeek: [5, 6] }, TZ);
    expect(weekend.map((s) => s.date)).toEqual(['2026-12-11', '2026-12-12']);
  });

  it('creates nothing when no date matches', () => {
    const oneDay = { startDate: '2026-12-07', endDate: '2026-12-07' };
    expect(shiftTimesInPeriod(oneDay, { ...NIGHT, daysOfWeek: [0] }, TZ)).toEqual([]);
  });
});

describe('dayPartOf', () => {
  it.each([
    ['05:00', 'day'],
    ['06:00', 'day'],
    ['11:59', 'day'],
    ['12:00', 'evening'],
    ['14:00', 'evening'],
    ['19:59', 'evening'],
    ['20:00', 'night'],
    ['22:00', 'night'],
    ['00:00', 'night'],
    ['04:59', 'night'],
  ])('puts a shift starting at %s in the %s part', (start, part) => {
    expect(dayPartOf(start)).toBe(part);
  });
});
