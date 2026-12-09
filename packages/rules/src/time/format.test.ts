import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatDayDate,
  formatDayName,
  formatInstantDate,
  formatInstantDayDate,
  formatTimeRange,
} from './format.ts';

const ZONE = 'Asia/Jerusalem';

describe('date and time text', () => {
  it('writes a date as day.month without leading zeros', () => {
    expect(formatDate('2026-12-03')).toBe('3.12');
  });

  it('adds the year when asked', () => {
    expect(formatDate('2027-04-21', { withYear: true })).toBe('21.4.2027');
  });

  it('writes the Hebrew day name before the date', () => {
    expect(formatDayDate('2026-12-10')).toBe('יום חמישי 10.12');
  });

  it('takes the locale as a parameter', () => {
    expect(formatDayDate('2026-12-10', 'en')).toBe('Thursday 10.12');
  });

  it('gives the day name alone for the roster label', () => {
    expect(formatDayName('2026-12-10')).toBe('יום חמישי');
    expect(formatDayName('2026-12-12', 'en')).toBe('Saturday');
  });

  it('joins a time range with an en dash and no spaces', () => {
    expect(formatTimeRange('22:00', '06:00')).toBe('22:00–06:00');
  });

  it('uses the org time zone for an instant, not UTC', () => {
    // 22:30 UTC on 2 December is already 3 December in Israel.
    const instant = Date.UTC(2026, 11, 2, 22, 30);
    expect(formatInstantDate(instant, ZONE)).toBe('3.12');
    expect(formatInstantDate(instant, ZONE, { withYear: true })).toBe('3.12.2026');
    expect(formatInstantDayDate(instant, ZONE)).toBe('יום חמישי 3.12');
    expect(formatInstantDayDate(instant, 'UTC', 'en')).toBe('Wednesday 2.12');
  });
});
