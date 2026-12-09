import { describe, expect, it } from 'vitest';
import {
  addDays,
  datesInRange,
  dayOfWeek,
  daysBetween,
  hoursBetween,
  instantOf,
  isCalendarDate,
  shiftByLocalDays,
  wallClock,
} from './zone.ts';

const TZ = 'Asia/Jerusalem';
const utc = (iso: string): number => Date.parse(`${iso}:00Z`);

describe('instantOf', () => {
  it('converts winter and summer wall-clock times (UTC+2 and UTC+3)', () => {
    expect(instantOf('2026-12-10', '22:00', TZ)).toBe(utc('2026-12-10T20:00'));
    expect(instantOf('2026-07-10', '22:00', TZ)).toBe(utc('2026-07-10T19:00'));
  });

  it('uses the next valid time for a time skipped when clocks go forward (02:30 → 03:00)', () => {
    // Israel, Friday 2026-03-27: 02:00 becomes 03:00.
    expect(instantOf('2026-03-27', '02:30', TZ)).toBe(utc('2026-03-27T00:00'));
    expect(wallClock(instantOf('2026-03-27', '02:30', TZ), TZ)).toEqual({
      date: '2026-03-27',
      time: '03:00',
    });
    expect(instantOf('2026-03-27', '03:00', TZ)).toBe(utc('2026-03-27T00:00'));
    expect(instantOf('2026-03-27', '01:59', TZ)).toBe(utc('2026-03-26T23:59'));
  });

  it('uses the first occurrence of a time repeated when clocks go back (01:30)', () => {
    // Israel, Sunday 2026-10-25: 02:00 becomes 01:00, so 01:30 happens twice.
    expect(instantOf('2026-10-25', '01:30', TZ)).toBe(utc('2026-10-24T22:30'));
    expect(instantOf('2026-10-25', '02:00', TZ)).toBe(utc('2026-10-25T00:00'));
  });

  it('works in a zone west of Greenwich and in one without DST', () => {
    expect(instantOf('2026-01-15', '09:00', 'America/New_York')).toBe(utc('2026-01-15T14:00'));
    expect(instantOf('2026-06-15', '09:00', 'Asia/Kolkata')).toBe(utc('2026-06-15T03:30'));
  });

  it('handles a clock change at midnight and a half-hour change', () => {
    // Cairo, 2026-04-24: 00:00 becomes 01:00, so midnight does not exist.
    expect(wallClock(instantOf('2026-04-24', '00:00', 'Africa/Cairo'), 'Africa/Cairo')).toEqual({
      date: '2026-04-24',
      time: '01:00',
    });
    // Lord Howe Island moves by 30 minutes: 02:15 on 2026-10-04 does not exist.
    expect(
      wallClock(instantOf('2026-10-04', '02:15', 'Australia/Lord_Howe'), 'Australia/Lord_Howe'),
    ).toEqual({ date: '2026-10-04', time: '02:30' });
  });

  it('rejects malformed dates and times', () => {
    expect(() => instantOf('10.12.2026', '22:00', TZ)).toThrow();
    expect(() => instantOf('2026-12-10', '24:00', TZ)).toThrow();
    expect(() => instantOf('2026-02-31', '10:00', TZ)).toThrow('Not a calendar date');
    expect(() => addDays('2026-02-31', 0)).toThrow();
  });
});

describe('wallClock', () => {
  it('shows an instant in the org zone, never in the device zone', () => {
    expect(wallClock(utc('2026-12-10T22:30'), TZ)).toEqual({ date: '2026-12-11', time: '00:30' });
    expect(wallClock(utc('2026-12-10T22:30'), 'UTC')).toEqual({
      date: '2026-12-10',
      time: '22:30',
    });
  });
});

describe('calendar helpers', () => {
  it('tells a real calendar date from one that only looks like a date', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2027-02-29')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('3.12.2026')).toBe(false);
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('numbers weekdays from Sunday = 0', () => {
    expect(dayOfWeek('2026-12-06')).toBe(0); // Sunday
    expect(dayOfWeek('2026-12-11')).toBe(5); // Friday
    expect(dayOfWeek('2026-12-12')).toBe(6); // Saturday
  });

  it('counts days between dates and lists an inclusive range', () => {
    expect(daysBetween('2026-12-06', '2026-12-12')).toBe(6);
    expect(daysBetween('2026-12-12', '2026-12-06')).toBe(-6);
    expect(datesInRange('2026-12-30', '2027-01-01')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
    expect(datesInRange('2026-12-12', '2026-12-06')).toEqual([]);
  });

  it('measures hours between instants', () => {
    expect(hoursBetween(utc('2026-12-10T20:00'), utc('2026-12-11T04:00'))).toBe(8);
  });
});

describe('shiftByLocalDays', () => {
  it.each([
    ['2026-03-22', '2026-03-29'], // across the spring change of 2026-03-27
    ['2026-10-18', '2026-10-25'], // across the autumn change of 2026-10-25
    ['2027-03-21', '2027-03-28'], // across 2027-03-26
    ['2027-10-24', '2027-10-31'], // across 2027-10-31
  ])('keeps "Sunday 20:00" one week after %s', (from, to) => {
    const next = shiftByLocalDays(instantOf(from, '20:00', TZ), 7, TZ);
    expect(wallClock(next, TZ)).toEqual({ date: to, time: '20:00' });
    expect(dayOfWeek(to)).toBe(0);
  });

  it('differs from adding 7 × 24 hours when a DST change is crossed', () => {
    const start = instantOf('2026-03-22', '20:00', TZ);
    const week = 7 * 24 * 3_600_000;
    expect(shiftByLocalDays(start, 7, TZ)).toBe(start + week - 3_600_000);
  });
});
