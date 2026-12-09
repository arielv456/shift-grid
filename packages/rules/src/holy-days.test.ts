import { describe, expect, it } from 'vitest';
import { TZ } from './fixtures.ts';
import {
  holyWindows,
  isHoly,
  shiftCategoryIds,
  type CalendarDay,
  type HolidayWindow,
  type ShabbatWindow,
} from './holy-days.ts';
import { instantOf } from './time/zone.ts';

// The suggested template: Friday 14:00 → Saturday 20:00, and the same hours around a holiday.
const SHABBAT: ShabbatWindow = {
  enabled: true,
  startDow: 5,
  start: '14:00',
  endDow: 6,
  end: '20:00',
};
const HOLIDAY: HolidayWindow = { enabled: true, eveStart: '14:00', end: '20:00' };
const at = (date: string, time: string): number => instantOf(date, time, TZ);
const day = (date: string, kind: CalendarDay['kind'] = 'chag', enabled = true): CalendarDay => ({
  date,
  kind,
  enabled,
});

function windows(
  calendar: CalendarDay[],
  range: { from: string; to: string },
  shabbat = SHABBAT,
  holiday = HOLIDAY,
): { startsAt: number; endsAt: number }[] {
  return holyWindows({ shabbat, holiday, calendar, range, timeZone: TZ });
}

describe('holy windows', () => {
  // 2026-12-04 is a Friday.
  const week = { from: '2026-11-29', to: '2026-12-05' };

  it('makes one Shabbat window a week, start inclusive and end exclusive', () => {
    const [shabbat, ...rest] = windows([], week).filter(
      (window) => window.endsAt > at('2026-11-29', '00:00'),
    );
    expect(rest).toEqual([]);
    expect(shabbat).toEqual({
      startsAt: at('2026-12-04', '14:00'),
      endsAt: at('2026-12-05', '20:00'),
    });
    const all = windows([], week);
    expect(isHoly(at('2026-12-04', '14:00'), all)).toBe(true);
    expect(isHoly(at('2026-12-04', '13:59'), all)).toBe(false);
    expect(isHoly(at('2026-12-05', '19:59'), all)).toBe(true);
    // The prototype's Saturday 22:00 shift is not Shabbat with the suggested window.
    expect(isHoly(at('2026-12-05', '20:00'), all)).toBe(false);
  });

  it('finds the Shabbat that began before the range and reaches into it', () => {
    const all = windows([], { from: '2026-12-05', to: '2026-12-05' });
    expect(isHoly(at('2026-12-05', '08:00'), all)).toBe(true);
  });

  it('runs a holiday from its eve to its end', () => {
    // A Wednesday holiday, far from Shabbat.
    const all = windows([day('2026-12-01', 'erev'), day('2026-12-02')], week);
    expect(all).toContainEqual({
      startsAt: at('2026-12-01', '14:00'),
      endsAt: at('2026-12-02', '20:00'),
    });
  });

  it('starts a holiday with its own date when the admins switched its eve off', () => {
    const all = windows([day('2026-12-01', 'erev', false), day('2026-12-02')], week);
    expect(all).toContainEqual({
      startsAt: at('2026-12-02', '00:00'),
      endsAt: at('2026-12-02', '20:00'),
    });
  });

  it('ignores a holiday that is switched off, and every holiday when the window is off', () => {
    const none = { startsAt: at('2026-12-01', '14:00'), endsAt: at('2026-12-02', '20:00') };
    expect(windows([day('2026-12-02', 'chag', false)], week)).not.toContainEqual(none);
    expect(
      windows([day('2026-12-02')], week, SHABBAT, { ...HOLIDAY, enabled: false }),
    ).not.toContainEqual(none);
    expect(windows([], week, { ...SHABBAT, enabled: false })).toEqual([]);
  });

  it('merges two holiday days in a row, and a holiday that runs into Shabbat, into one window', () => {
    // Thursday and Friday holidays, then Shabbat: one window from Wednesday 14:00 to Saturday 20:00.
    const all = windows([day('2026-12-03'), day('2026-12-04')], week);
    expect(all).toContainEqual({
      startsAt: at('2026-12-02', '14:00'),
      endsAt: at('2026-12-05', '20:00'),
    });
    expect(isHoly(at('2026-12-03', '22:00'), all)).toBe(true);
  });

  it('merges holy days on consecutive dates even when their own hours leave a gap', () => {
    // Shabbat ends 18:00; the Sunday holiday's eve starts 19:00: still one window.
    const all = windows(
      [day('2026-12-06')],
      { from: '2026-12-04', to: '2026-12-06' },
      { ...SHABBAT, end: '18:00' },
      { ...HOLIDAY, eveStart: '19:00' },
    );
    expect(isHoly(at('2026-12-05', '18:30'), all)).toBe(true);
    expect(all).toContainEqual({
      startsAt: at('2026-12-04', '14:00'),
      endsAt: at('2026-12-06', '20:00'),
    });
  });

  it('follows the wall clock across a clock change', () => {
    // 2026-03-27: the clocks move forward on the night between Thursday and Friday.
    const all = windows([], { from: '2026-03-27', to: '2026-03-28' });
    expect(all).toContainEqual({
      startsAt: at('2026-03-27', '14:00'),
      endsAt: at('2026-03-28', '20:00'),
    });
  });
});

describe('shift categories', () => {
  const all = windows([], { from: '2026-12-04', to: '2026-12-05' });

  it('adds the calendar category to a shift that starts inside a window', () => {
    const friday = { startsAt: at('2026-12-04', '22:00'), timeCategoryId: 'night' };
    expect(shiftCategoryIds(friday, all, 'shabbat')).toEqual(['night', 'shabbat']);
    const thursday = { startsAt: at('2026-12-03', '22:00'), timeCategoryId: 'night' };
    expect(shiftCategoryIds(thursday, all, 'shabbat')).toEqual(['night']);
  });

  it('gives no calendar category in an org that does not use one, and none at all to a bare shift', () => {
    const friday = { startsAt: at('2026-12-04', '22:00'), timeCategoryId: null };
    expect(shiftCategoryIds(friday, all, null)).toEqual([]);
    expect(shiftCategoryIds(friday, all, 'shabbat')).toEqual(['shabbat']);
  });
});
