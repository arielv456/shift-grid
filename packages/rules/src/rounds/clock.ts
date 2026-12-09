// Quiet hours in turns: between `from` and `to` on the org's wall clock the turn clock pauses.
// A turn that starts inside them starts running at `to`. Wall-clock times go through the time module, so a
// DST change inside a turn or inside the quiet hours counts real minutes only.
import { addDays, instantOf, wallClock, type Instant, type LocalTime } from '../time/zone.ts';

const MINUTE_MS = 60_000;

export type QuietHours = { from: LocalTime; to: LocalTime } | null;
type Quiet = NonNullable<QuietHours>;

/** Quiet hours that pause nothing: none set, or `from` equal to `to`. */
const isNone = (quiet: QuietHours): quiet is null => quiet === null || quiet.from === quiet.to;

/** Whether `at` falls inside the quiet hours; they may cross midnight (23:00–07:00). */
export function isQuiet(at: Instant, quiet: QuietHours, timeZone: string): boolean {
  if (isNone(quiet)) return false;
  const { time } = wallClock(at, timeZone);
  return quiet.from < quiet.to
    ? time >= quiet.from && time < quiet.to
    : time >= quiet.from || time < quiet.to;
}

/** The first instant after `at` at which the wall clock shows `time`. */
function nextAt(at: Instant, time: LocalTime, timeZone: string): Instant {
  const { date } = wallClock(at, timeZone);
  const today = instantOf(date, time, timeZone);
  return today > at ? today : instantOf(addDays(date, 1), time, timeZone);
}

export type TurnWindow = {
  /** When the turn's clock starts: the start itself, or the end of the quiet hours it fell in. */
  runsFrom: Instant;
  /** When `minutes` of running clock have passed. */
  endsAt: Instant;
};

/**
 * The running window of `minutes` of turn clock from `start`.
 * Example: 30 minutes from 22:50 with quiet hours 23:00–07:00 → runs from 22:50, ends at 07:20.
 */
export function turnWindow(
  start: Instant,
  minutes: number,
  quiet: QuietHours,
  timeZone: string,
): TurnWindow {
  if (isNone(quiet)) return { runsFrom: start, endsAt: start + minutes * MINUTE_MS };
  const runsFrom = isQuiet(start, quiet, timeZone) ? nextAt(start, quiet.to, timeZone) : start;
  return { runsFrom, endsAt: runFor(runsFrom, minutes * MINUTE_MS, quiet, timeZone) };
}

/** When `duration` of running clock from `from` (outside quiet hours) is used up. */
function runFor(from: Instant, duration: number, quiet: Quiet, timeZone: string): Instant {
  let at = from;
  let remaining = duration;
  for (;;) {
    const pause = nextAt(at, quiet.from, timeZone);
    if (at + remaining <= pause) return at + remaining;
    remaining -= pause - at;
    at = nextAt(pause, quiet.to, timeZone);
  }
}

/**
 * How much running turn clock is left from `now` until `endsAt`: the quiet hours on the way do not count.
 * Example: at 22:50 a turn ending at 07:20 with quiet hours 23:00–07:00 has 30 minutes left.
 */
export function runningLeft(
  now: Instant,
  endsAt: Instant,
  quiet: QuietHours,
  timeZone: string,
): number {
  if (endsAt <= now) return 0;
  if (isNone(quiet)) return endsAt - now;
  const from = isQuiet(now, quiet, timeZone) ? nextAt(now, quiet.to, timeZone) : now;
  return runningBetween(from, endsAt, quiet, timeZone);
}

/** Running clock from `from` (outside quiet hours) to `endsAt`. */
function runningBetween(from: Instant, endsAt: Instant, quiet: Quiet, timeZone: string): number {
  let at = from;
  let left = 0;
  while (at < endsAt) {
    const pause = Math.min(nextAt(at, quiet.from, timeZone), endsAt);
    left += pause - at;
    at = nextAt(pause, quiet.to, timeZone);
  }
  return left;
}

/** The end of the quiet hours `now` falls in, when the turn clock starts again; null outside them. */
export function pausedUntil(now: Instant, quiet: QuietHours, timeZone: string): Instant | null {
  if (isNone(quiet) || !isQuiet(now, quiet, timeZone)) return null;
  return nextAt(now, quiet.to, timeZone);
}
