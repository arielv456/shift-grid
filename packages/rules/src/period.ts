// The life of a period: its status from the clock, the stage that is running, what makes a list of
// stages valid, and the next period of a recurring one. Pure: `now` and the time zone are parameters.
import {
  addDays,
  daysBetween,
  instantOf,
  shiftByLocalDays,
  type Instant,
  type LocalDate,
} from './time/zone.ts';

export type StageTime = { id: string; startsAt: Instant; endsAt: Instant };
export type PublishedStatus = 'scheduled' | 'active' | 'closed' | 'archived';

const FIRST_MINUTE = '00:00';

/** 00:00 org time on the day after the period's last date: when a period is archived. */
export function archiveInstant(endDate: LocalDate, timeZone: string): Instant {
  return instantOf(addDays(endDate, 1), FIRST_MINUTE, timeZone);
}

/**
 * The status a published period has at `now`: `scheduled` until the first stage starts, `active`
 * while any stage is running or still to come, `closed` once the last one has ended, `archived` from the
 * day after the period's last date. A draft is not handled here: only publishing moves it on.
 */
export function publishedStatusAt(
  period: { endDate: LocalDate; stages: StageTime[] },
  timeZone: string,
  now: Instant,
): PublishedStatus {
  if (now >= archiveInstant(period.endDate, timeZone)) return 'archived';
  const first = Math.min(...period.stages.map((stage) => stage.startsAt));
  const last = Math.max(...period.stages.map((stage) => stage.endsAt));
  if (period.stages.length === 0 || now >= last) return 'closed';
  return now >= first ? 'active' : 'scheduled';
}

/** The stage that is running at `now`, or null between stages (no picking then). */
export function stageAt<S extends StageTime>(stages: S[], now: Instant): S | null {
  return stages.find((stage) => now >= stage.startsAt && now < stage.endsAt) ?? null;
}

/** When a recurring period's successor is made: `createDaysBefore` days before the last date, 00:00 org time. */
export function recurrenceInstant(
  period: { endDate: LocalDate },
  createDaysBefore: number,
  timeZone: string,
): Instant {
  return instantOf(addDays(period.endDate, -createDaysBefore), FIRST_MINUTE, timeZone);
}

export type TransitionPeriod = {
  endDate: LocalDate;
  stages: StageTime[];
  /** Set while the period is recurring and has no successor yet. */
  recurrenceDaysBefore: number | null;
};

/**
 * The next moment the dispatcher has something to do for a published period (`nextTransitionAt`):
 * a stage starting or ending, the period being archived, or its successor being due. Null when nothing is left.
 */
export function nextTransitionAt(
  period: TransitionPeriod,
  timeZone: string,
  now: Instant,
): Instant | null {
  const moments = [
    ...period.stages.flatMap((stage) => [stage.startsAt, stage.endsAt]),
    archiveInstant(period.endDate, timeZone),
    ...(period.recurrenceDaysBefore === null
      ? []
      : [recurrenceInstant(period, period.recurrenceDaysBefore, timeZone)]),
  ].filter((moment) => moment > now);
  return moments.length === 0 ? null : Math.min(...moments);
}

export type StageProblem = 'STAGE_EMPTY' | 'STAGE_ORDER' | 'STAGE_DUPLICATE';

/** Stages come in order and never overlap; each has a length and its own ID. */
export function stagesProblem(stages: StageTime[]): StageProblem | null {
  if (new Set(stages.map((stage) => stage.id)).size !== stages.length) return 'STAGE_DUPLICATE';
  if (stages.some((stage) => stage.endsAt <= stage.startsAt)) return 'STAGE_EMPTY';
  const isOrdered = stages.every((stage, index) => {
    const previous = stages[index - 1];
    return previous === undefined || stage.startsAt >= previous.endsAt;
  });
  return isOrdered ? null : 'STAGE_ORDER';
}

/** True when two ranges of local dates (both ends inclusive) share a date. */
export function datesOverlap(
  a: { startDate: LocalDate; endDate: LocalDate },
  b: { startDate: LocalDate; endDate: LocalDate },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/**
 * The successor of a recurring period: the same number of days, right after it, with every stage
 * moved by that many days on the wall clock — so "Sunday 20:00" stays Sunday 20:00 across a clock change.
 */
export function nextPeriodOf<S extends StageTime>(
  period: { startDate: LocalDate; endDate: LocalDate; stages: S[] },
  timeZone: string,
): { startDate: LocalDate; endDate: LocalDate; stages: S[] } {
  const days = daysBetween(period.startDate, period.endDate) + 1;
  return {
    startDate: addDays(period.startDate, days),
    endDate: addDays(period.endDate, days),
    stages: period.stages.map((stage) => ({
      ...stage,
      startsAt: shiftByLocalDays(stage.startsAt, days, timeZone),
      endsAt: shiftByLocalDays(stage.endsAt, days, timeZone),
    })),
  };
}
