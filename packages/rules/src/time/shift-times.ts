// Turning a shift type's local hours into real shifts for the dates of a period.
import { invariant } from '../invariant.ts';
import {
  addDays,
  datesInRange,
  dayOfWeek,
  instantOf,
  type Instant,
  type LocalDate,
  type LocalTime,
} from './zone.ts';

export type ShiftHours = {
  startLocal: LocalTime;
  /** At or before `startLocal` means the shift ends on the next day. */
  endLocal: LocalTime;
};

export type GeneratedShiftTime = ShiftHours & {
  /** The local date of the start: the date the shift belongs to. */
  date: LocalDate;
  startsAt: Instant;
  endsAt: Instant;
};

/**
 * The instants of one shift on one date. On a night when the clocks change the shift is an hour longer or
 * shorter, which is correct: people work by the wall clock.
 */
export function shiftTimeOn(
  date: LocalDate,
  hours: ShiftHours,
  timeZone: string,
): GeneratedShiftTime {
  const endDate = hours.endLocal <= hours.startLocal ? addDays(date, 1) : date;
  const startsAt = instantOf(date, hours.startLocal, timeZone);
  const endsAt = instantOf(endDate, hours.endLocal, timeZone);
  // Both hours inside the skipped hour of a clock change would give a shift of no length.
  invariant(
    endsAt > startsAt,
    `The shift ${hours.startLocal}–${hours.endLocal} has no length on ${date}`,
  );
  return { ...hours, date, startsAt, endsAt };
}

/** One shift for every date of the period whose weekday is in `daysOfWeek` (0 = Sunday). */
export function shiftTimesInPeriod(
  period: { startDate: LocalDate; endDate: LocalDate },
  type: ShiftHours & { daysOfWeek: number[] },
  timeZone: string,
): GeneratedShiftTime[] {
  const { startLocal, endLocal } = type;
  return datesInRange(period.startDate, period.endDate)
    .filter((date) => type.daysOfWeek.includes(dayOfWeek(date)))
    .map((date) => shiftTimeOn(date, { startLocal, endLocal }, timeZone));
}

/** The part of the day a shift starts in: it picks the shift's icon and colour on the screens. */
export type DayPart = 'day' | 'evening' | 'night';

// A start from 05:00 is a day shift, from 12:00 an evening shift, from 20:00 until 05:00 a night shift.
const DAY_FROM_HOUR = 5;
const EVENING_FROM_HOUR = 12;
const NIGHT_FROM_HOUR = 20;

export function dayPartOf(startLocal: LocalTime): DayPart {
  const hour = Number(startLocal.slice(0, 2));
  if (hour >= DAY_FROM_HOUR && hour < EVENING_FROM_HOUR) return 'day';
  if (hour >= EVENING_FROM_HOUR && hour < NIGHT_FROM_HOUR) return 'evening';
  return 'night';
}
