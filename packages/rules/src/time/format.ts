// The one module that turns dates and times into text. Pure: a local date or an instant plus a time
// zone go in, text comes out. The locale is a parameter (default Hebrew), so a second language is a seam.
import { wallClock, type Instant, type LocalDate, type LocalTime } from './zone.ts';

export const DEFAULT_LOCALE = 'he';

/** The en dash between the two ends of a range. */
const RANGE_DASH = '–';

function parts(date: LocalDate): { year: number; month: number; day: number } {
  const [year = 0, month = 0, day = 0] = date.split('-').map(Number);
  return { year, month, day };
}

/** A calendar date as a UTC instant at noon, so formatting it in UTC can never slip to another day. */
function noonUtc(date: LocalDate): Date {
  const { year, month, day } = parts(date);
  const NOON = 12;
  return new Date(Date.UTC(year, month - 1, day, NOON));
}

/** `10.12`, or `10.12.2026` with the year. */
export function formatDate(date: LocalDate, options: { withYear?: boolean } = {}): string {
  const { year, month, day } = parts(date);
  const short = `${String(day)}.${String(month)}`;
  return options.withYear ? `${short}.${String(year)}` : short;
}

/** The day's name alone, e.g. Thursday in the reader's language (the roster's day label). */
export function formatDayName(date: LocalDate, locale: string = DEFAULT_LOCALE): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
    noonUtc(date),
  );
}

/** The day's name, then day and month, e.g. Thursday 10.12 in the reader's language. */
export function formatDayDate(date: LocalDate, locale: string = DEFAULT_LOCALE): string {
  return `${formatDayName(date, locale)} ${formatDate(date)}`;
}

/** `22:00–06:00`: en dash, no spaces. */
export function formatTimeRange(start: LocalTime, end: LocalTime): string {
  return `${start}${RANGE_DASH}${end}`;
}

/** The local date of an instant in the org's time zone, as `10.12` or `10.12.2026`. */
export function formatInstantDate(
  instant: Instant,
  timeZone: string,
  options: { withYear?: boolean } = {},
): string {
  return formatDate(wallClock(instant, timeZone).date, options);
}

/** The local day of an instant in the org's time zone: the day's name, then day and month. */
export function formatInstantDayDate(
  instant: Instant,
  timeZone: string,
  locale: string = DEFAULT_LOCALE,
): string {
  return formatDayDate(wallClock(instant, timeZone).date, locale);
}

/** Marks some engines put around right-to-left text; the page already has a direction. */
const DIRECTION_MARKS = /[\u200e\u200f\u061c]/g;

/**
 * A range of dates the way the language writes it, e.g. 6–12 of a month in Hebrew, with the month
 * named once when both ends share it. The dash is the en dash with no spaces around it.
 */
export function formatDateRange(
  start: LocalDate,
  end: LocalDate,
  locale: string = DEFAULT_LOCALE,
): string {
  const format = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  return format
    .formatRange(noonUtc(start), noonUtc(end))
    .replace(DIRECTION_MARKS, '')
    .replace(/\s*[\u2013\u2014-]\s*/, RANGE_DASH);
}
