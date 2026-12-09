// The notices the dispatcher writes on its own: a stage opened, a stage closing soon, the admins'
// under-staffed alert and the reminders before a shift. Pure: the clock and the stored markers arrive as
// parameters, and every answer says what is due now that wasn't announced yet.
import type { OrgSettings } from './schema/org.ts';
import type { NoticesDoc } from './schema/notify.ts';
import type { Stage } from './schema/period.ts';
import { addDays, instantOf, wallClock, type Instant, type LocalDate } from './time/zone.ts';

const HOUR_MS = 60 * 60 * 1000;
/** "closing soon" goes 24 hours before the end, or halfway through a shorter stage. */
const CLOSING_LEAD_MS = 24 * HOUR_MS;
/** Stages members pick in, whose opening is announced. */
const ANNOUNCED_METHODS: readonly Stage['method'][] = ['open', 'rounds', 'preferences'];
/** Stages where "you haven't completed" means something before the end. */
const CLOSING_METHODS: readonly Stage['method'][] = ['open', 'rounds'];

export function stageClosingAt(stage: Pick<Stage, 'startsAt' | 'endsAt'>): Instant {
  const length = stage.endsAt - stage.startsAt;
  return stage.endsAt - Math.min(CLOSING_LEAD_MS, Math.floor(length / 2));
}

/**
 * Stages to announce now. Kept by state, not by the moment crossed: a stage already running when its
 * period is published, or while the dispatcher was down, is still announced while it runs.
 */
export function stageNoticesDue(
  stages: readonly Stage[],
  notices: Pick<NoticesDoc, 'openedStageIds' | 'closingStageIds'>,
  now: Instant,
): { opened: Stage[]; closing: Stage[] } {
  const running = stages.filter((stage) => stage.startsAt <= now && now < stage.endsAt);
  return {
    opened: running.filter((stage) => isOpenedDue(stage, notices.openedStageIds)),
    closing: running.filter((stage) => isClosingDue(stage, notices.closingStageIds, now)),
  };
}

const isOpenedDue = (stage: Stage, sent: readonly string[]): boolean =>
  ANNOUNCED_METHODS.includes(stage.method) && !sent.includes(stage.id);

const isClosingDue = (stage: Stage, sent: readonly string[], now: Instant): boolean =>
  CLOSING_METHODS.includes(stage.method) &&
  stageClosingAt(stage) <= now &&
  !sent.includes(stage.id);

/** The second reminder for an `auto` stage nobody ran goes 2 hours before it ends. */
const AUTO_LATE_LEAD_MS = 2 * HOUR_MS;

export type AutoReminder = { stage: Stage; key: string };

/**
 * The admins' reminders for a running `auto` stage with no draft run since it started: one at the
 * start and one 2 hours before the end. A stage first seen inside its last 2 hours (short, or the
 * dispatcher was down) gets only the second, so the admins never hear twice in a row.
 */
export function autoRemindersDue(
  stages: readonly Stage[],
  sent: readonly string[],
  lastRunAt: Instant | null,
  now: Instant,
): AutoReminder[] {
  return stages.flatMap((stage) => {
    const isRunning = stage.startsAt <= now && now < stage.endsAt;
    const hasRun = lastRunAt !== null && lastRunAt >= stage.startsAt;
    if (stage.method !== 'auto' || !isRunning || hasRun) return [];
    const isLate = stage.endsAt - AUTO_LATE_LEAD_MS <= now;
    const key = `${stage.id}:${isLate ? 'late' : 'start'}`;
    return sent.includes(key) ? [] : [{ stage, key }];
  });
}

export type StaffingShift = { id: string; startsAt: Instant; headcount: number; assigned: number };
export type UnderstaffedGroup = { hours: number; shiftIds: string[]; missing: number };

export const understaffedKey = (shiftId: string, hours: number): string =>
  `${shiftId}:${String(hours)}`;

/**
 * Shifts still ahead that miss people and came within an alert threshold. A shift goes into the
 * group of the smallest threshold it is within, once per threshold; a shift first seen inside 24 hours is
 * alerted once, not for 48 and 24 together. Returns one group per threshold and the markers to store.
 */
export function understaffedDue(
  shifts: readonly StaffingShift[],
  thresholds: readonly number[],
  alerted: readonly string[],
  now: Instant,
): { groups: UnderstaffedGroup[]; markers: string[] } {
  const done = new Set(alerted);
  const ascending = [...new Set(thresholds)].sort((a, b) => a - b);
  const due = shifts.flatMap((shift) => dueAlert(shift, ascending, done, now) ?? []);
  const markers = due.flatMap(({ shift, within }) =>
    within.map((hours) => understaffedKey(shift.id, hours)).filter((key) => !done.has(key)),
  );
  return { groups: groupAlerts(due), markers };
}

/** A shift due an alert: its smallest threshold first in `within`, the ones it is inside after. */
type DueAlert = { shift: StaffingShift; missing: number; hours: number; within: number[] };

function dueAlert(
  shift: StaffingShift,
  ascending: number[],
  done: ReadonlySet<string>,
  now: Instant,
): DueAlert | null {
  const missing = shift.headcount - shift.assigned;
  if (missing <= 0 || shift.startsAt <= now) return null;
  const within = ascending.filter((hours) => shift.startsAt - now <= hours * HOUR_MS);
  const hours = within[0];
  if (hours === undefined || done.has(understaffedKey(shift.id, hours))) return null;
  return { shift, missing, hours, within };
}

function groupAlerts(due: DueAlert[]): UnderstaffedGroup[] {
  const byHours = new Map<number, UnderstaffedGroup>();
  for (const { shift, missing, hours } of due) {
    const group = byHours.get(hours) ?? { hours, shiftIds: [], missing: 0 };
    group.shiftIds.push(shift.id);
    group.missing += missing;
    byHours.set(hours, group);
  }
  return [...byHours.values()];
}

type ReminderRule = OrgSettings['memberReminders'][number];

/** Where to look for shifts whose reminder falls inside `(from, to]`. */
export type ReminderSearch =
  | { key: string; kind: 'startsAt'; after: Instant; upTo: Instant; hours: number }
  | { key: string; kind: 'date'; dates: LocalDate[]; at: string };

/** A stable name per reminder rule, so the same reminder of the same shift is written once. */
export const reminderKey = (rule: ReminderRule): string =>
  rule.kind === 'hoursBefore' ? `h${String(rule.hours)}` : `e${rule.at.replace(':', '')}`;

/** The shifts each reminder rule is due for, given the window since the dispatcher last looked. */
export function reminderSearches(
  rules: readonly ReminderRule[],
  from: Instant,
  to: Instant,
  timeZone: string,
): ReminderSearch[] {
  return rules.map((rule): ReminderSearch => {
    const key = reminderKey(rule);
    if (rule.kind === 'hoursBefore') {
      const lead = rule.hours * HOUR_MS;
      return { key, kind: 'startsAt', after: from + lead, upTo: to + lead, hours: rule.hours };
    }
    return { key, kind: 'date', dates: eveDates(rule.at, from, to, timeZone), at: rule.at };
  });
}

/** The days after each local date whose `at` falls inside `(from, to]`: an evening reminder is for the next day. */
function eveDates(at: string, from: Instant, to: Instant, timeZone: string): LocalDate[] {
  const dates: LocalDate[] = [];
  const last = wallClock(to, timeZone).date;
  for (let day = wallClock(from, timeZone).date; day <= last; day = addDays(day, 1)) {
    const instant = instantOf(day, at, timeZone);
    if (from < instant && instant <= to) dates.push(addDays(day, 1));
  }
  return dates;
}

/** When a shift's reminder is due; an assignment made after it gets no reminder. */
export function reminderAtFor(
  search: ReminderSearch,
  shift: { date: LocalDate; startsAt: Instant },
  timeZone: string,
): Instant {
  return search.kind === 'startsAt'
    ? shift.startsAt - search.hours * HOUR_MS
    : instantOf(addDays(shift.date, -1), search.at, timeZone);
}
