// Every conversion between an instant and an org's wall clock goes through this module.
// Instants are UTC milliseconds; local dates are 'YYYY-MM-DD' and local times 'HH:MM' in the org's zone.
// Built on the native Intl API only (no time-zone library). Nothing here reads the system clock.
import { invariant } from '../invariant.ts';

export type LocalDate = string; // 'YYYY-MM-DD'
export type LocalTime = string; // 'HH:MM'
export type Instant = number; // UTC milliseconds

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type WallClock = { date: LocalDate; time: LocalTime };

const WALL_CLOCK_PARTS: Intl.DateTimeFormatOptions = {
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
};

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let found = formatters.get(timeZone);
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', { ...WALL_CLOCK_PARTS, timeZone });
    formatters.set(timeZone, found);
  }
  return found;
}

/** The wall clock an instant shows in a time zone. */
export function wallClock(instant: Instant, timeZone: string): WallClock {
  const parts: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(instant)) parts[part.type] = part.value;
  const { year, month, day, hour, minute } = parts;
  invariant(year && month && day && hour && minute, 'Intl returned an incomplete date');
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
}

/** Prints a UTC instant as 'YYYY-MM-DD'. Built once: this runs inside every date comparison. */
const isoDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' });

function parseDate(date: LocalDate): [year: number, month: number, day: number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  invariant(match, `Not a YYYY-MM-DD date: ${date}`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // 31 February would silently roll into March; a date that is not on the calendar is a bug upstream.
  const check = isoDate.format(Date.UTC(year, month - 1, day));
  invariant(check === date, `Not a calendar date: ${date}`);
  return [year, month, day];
}

/** True for a 'YYYY-MM-DD' that is a real day of the calendar (30 February is not). */
export function isCalendarDate(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return false;
  return (
    isoDate.format(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) === date
  );
}

function parseTime(time: LocalTime): [hour: number, minute: number] {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  invariant(match, `Not an HH:MM time: ${time}`);
  return [Number(match[1]), Number(match[2])];
}

/** The same wall-clock reading taken as if it were UTC; the unit all local arithmetic is done in. */
function asUtc(date: LocalDate, time: LocalTime): number {
  const [year, month, day] = parseDate(date);
  const [hour, minute] = parseTime(time);
  return Date.UTC(year, month - 1, day, hour, minute);
}

/** Offset of the zone from UTC at an instant, in milliseconds (positive east of Greenwich). */
function offsetAt(instant: Instant, timeZone: string): number {
  const clock = wallClock(instant, timeZone);
  return asUtc(clock.date, clock.time) - Math.floor(instant / MINUTE) * MINUTE;
}

/**
 * The instant at which the zone's clocks show `date` + `time`:
 * - a time that occurs twice (clocks go back) → the first occurrence;
 * - a time that does not exist (clocks go forward) → the next valid time, the moment the clocks jump.
 */
export function instantOf(date: LocalDate, time: LocalTime, timeZone: string): Instant {
  const local = asUtc(date, time);
  // The offsets a day before and a day after bracket any single transition near this time.
  const offsets = [offsetAt(local - DAY, timeZone), offsetAt(local + DAY, timeZone)];
  const candidates = offsets
    .map((offset) => local - offset)
    .filter((candidate) => {
      const clock = wallClock(candidate, timeZone);
      return clock.date === date && clock.time === time;
    });
  if (candidates.length > 0) return Math.min(...candidates);
  // The time falls in a gap: the answer is the instant the offset changes.
  const before = local - Math.max(...offsets) - HOUR;
  const after = local - Math.min(...offsets) + HOUR;
  return offsetChangeAt(before, after, timeZone);
}

/**
 * The first minute in `(before, after]` at which the zone's offset is no longer the one at `before`, by
 * bisection. The offset at `after` must differ: otherwise no instant in between shows the time asked for.
 */
export function offsetChangeAt(before: Instant, after: Instant, timeZone: string): Instant {
  const offsetBefore = offsetAt(before, timeZone);
  invariant(offsetBefore !== offsetAt(after, timeZone), 'No offset change in the range');
  let [low, high] = [before, after];
  while (high - low > MINUTE) {
    const middle = low + Math.floor((high - low) / 2 / MINUTE) * MINUTE;
    if (offsetAt(middle, timeZone) === offsetBefore) low = middle;
    else high = middle;
  }
  return high;
}

/** The local date `days` days after `date` (negative for before). Pure calendar arithmetic. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const [year, month, day] = parseDate(date);
  return isoDate.format(Date.UTC(year, month - 1, day + days));
}

/** Day of the week of a local date: 0 = Sunday … 6 = Saturday (the week starts on Sunday). */
export function dayOfWeek(date: LocalDate): number {
  const [year, month, day] = parseDate(date);
  // 1970-01-01 was a Thursday (4).
  const days = Math.round(Date.UTC(year, month - 1, day) / DAY);
  return (((days + 4) % 7) + 7) % 7;
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  const [fy, fm, fd] = parseDate(from);
  const [ty, tm, td] = parseDate(to);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY);
}

/** Every local date from `start` to `end`, both included. */
export function datesInRange(start: LocalDate, end: LocalDate): LocalDate[] {
  const count = daysBetween(start, end) + 1;
  return Array.from({ length: Math.max(0, count) }, (_, index) => addDays(start, index));
}

/**
 * Moves an instant by whole days on the org's wall clock: same local time, `days` later.
 * Recurrence and stage shifting use this; a fixed number of UTC hours would drift across a DST change.
 */
export function shiftByLocalDays(instant: Instant, days: number, timeZone: string): Instant {
  const clock = wallClock(instant, timeZone);
  return instantOf(addDays(clock.date, days), clock.time, timeZone);
}

/** Hours between two instants, as a fraction. */
export function hoursBetween(earlier: Instant, later: Instant): number {
  return (later - earlier) / HOUR;
}
