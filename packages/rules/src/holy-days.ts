// Shabbat and holidays: which shifts carry the org's calendar category. A shift carries it when its
// start falls inside a window; the windows come from the org's settings and its holiday calendar.
import {
  addDays,
  datesInRange,
  dayOfWeek,
  daysBetween,
  instantOf,
  type Instant,
  type LocalDate,
  type LocalTime,
} from './time/zone.ts';

export type ShabbatWindow = {
  enabled: boolean;
  startDow: number;
  start: LocalTime;
  endDow: number;
  end: LocalTime;
};
export type HolidayWindow = { enabled: boolean; eveStart: LocalTime; end: LocalTime };
export type CalendarDay = { date: LocalDate; kind: 'erev' | 'chag'; enabled: boolean };

/** A stretch of holy time: start inclusive, end exclusive. */
export type HolyWindow = { startsAt: Instant; endsAt: Instant };

type HolyDay = HolyWindow & {
  /** The local date the window ends on: two holy days on consecutive dates are one window. */
  date: LocalDate;
};

const WEEK = 7;
const FIRST_MINUTE = '00:00';

type DateRange = { from: LocalDate; to: LocalDate };

function shabbatDays(window: ShabbatWindow, range: DateRange, timeZone: string): HolyDay[] {
  if (!window.enabled) return [];
  const length = (window.endDow - window.startDow + WEEK) % WEEK;
  const dayFrom = (startDate: LocalDate): HolyDay => {
    const endDate = addDays(startDate, length);
    const startsAt = instantOf(startDate, window.start, timeZone);
    return { date: endDate, startsAt, endsAt: instantOf(endDate, window.end, timeZone) };
  };
  // Start a week early, so a window that began before the range and reaches into it is found.
  return datesInRange(addDays(range.from, -WEEK), range.to)
    .filter((date) => dayOfWeek(date) === window.startDow)
    .map(dayFrom)
    .filter((day) => day.endsAt > day.startsAt);
}

/** An eve the admins switched off: the holiday then starts with its own date. */
function holidayStart(
  date: LocalDate,
  hasEve: boolean,
  window: HolidayWindow,
  tz: string,
): Instant {
  return hasEve
    ? instantOf(addDays(date, -1), window.eveStart, tz)
    : instantOf(date, FIRST_MINUTE, tz);
}

function holidayDays(window: HolidayWindow, calendar: CalendarDay[], timeZone: string): HolyDay[] {
  if (!window.enabled) return [];
  const eves = new Map(
    calendar.filter((day) => day.kind === 'erev').map((day) => [day.date, day.enabled]),
  );
  return calendar
    .filter((day) => day.kind === 'chag' && day.enabled)
    .map(({ date }) => {
      const hasEve = eves.get(addDays(date, -1)) !== false;
      const startsAt = holidayStart(date, hasEve, window, timeZone);
      return { date, startsAt, endsAt: instantOf(date, window.end, timeZone) };
    })
    .filter((day) => day.endsAt > day.startsAt);
}

const joins = (last: HolyDay, day: HolyDay): boolean =>
  daysBetween(last.date, day.date) <= 1 || day.startsAt <= last.endsAt;

const joined = (last: HolyDay, day: HolyDay): HolyDay => ({
  date: day.date > last.date ? day.date : last.date,
  startsAt: Math.min(last.startsAt, day.startsAt),
  endsAt: Math.max(last.endsAt, day.endsAt),
});

/** A holy day followed by another holy day or by Shabbat is one continuous window. */
function mergeDays(days: HolyDay[]): HolyDay[] {
  const merged: HolyDay[] = [];
  for (const day of days) {
    const last = merged.at(-1);
    if (last && joins(last, day)) merged[merged.length - 1] = joined(last, day);
    else merged.push(day);
  }
  return merged;
}

/**
 * The holy windows that touch a range of dates, merged: a holy day followed by another holy day or by
 * Shabbat is one continuous window from the first start to the last end.
 */
export function holyWindows(input: {
  shabbat: ShabbatWindow;
  holiday: HolidayWindow;
  calendar: CalendarDay[];
  range: DateRange;
  timeZone: string;
}): HolyWindow[] {
  const { shabbat, holiday, calendar, range, timeZone } = input;
  const days = [
    ...shabbatDays(shabbat, range, timeZone),
    ...holidayDays(holiday, calendar, timeZone),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.startsAt - b.startsAt);
  return mergeDays(days).map(({ startsAt, endsAt }) => ({ startsAt, endsAt }));
}

/** True when the instant is inside one of the windows (start inclusive, end exclusive). */
export function isHoly(instant: Instant, windows: HolyWindow[]): boolean {
  return windows.some((window) => instant >= window.startsAt && instant < window.endsAt);
}

/**
 * A shift's categories: its time category, plus the org's calendar category when the shift starts
 * inside a holy window. `calendarCategoryId` is null for an org that does not use the category.
 */
export function shiftCategoryIds(
  shift: { startsAt: Instant; timeCategoryId: string | null },
  windows: HolyWindow[],
  calendarCategoryId: string | null,
): string[] {
  return [
    ...(shift.timeCategoryId === null ? [] : [shift.timeCategoryId]),
    ...(calendarCategoryId !== null && isHoly(shift.startsAt, windows) ? [calendarCategoryId] : []),
  ];
}
