// What the admin dashboard picks out, worked out from the period list and a period's shifts.
// Pure, so it is tested without Firestore.
import {
  publishedStatusAt,
  type HomeStage,
  type Instant,
  type LocalDate,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import type { Item } from '../../data/useFirestore.ts';
import { isOpen } from '../overview/overview.ts';

/** At most this many published periods get a card, and this many drafts. */
export const MAX_LIVE_CARDS = 3;
export const MAX_DRAFT_CARDS = 2;
/** Empty shifts starting within the next 48 hours are listed with "fill". */
export const SOON_HOURS = 48;
const HOUR_MS = 3_600_000;

/**
 * The periods that matter now: published ones not yet archived, the earliest first, then drafts, the
 * newest first. `periods` is newest first, as the dashboard reads it.
 */
export function periodsThatMatter(
  periods: readonly Item<Period>[],
  timeZone: string,
  now: Instant,
): { live: Item<Period>[]; drafts: Item<Period>[] } {
  const live = periods
    .filter(
      (item) =>
        item.data.status !== 'draft' && publishedStatusAt(item.data, timeZone, now) !== 'archived',
    )
    .sort((a, b) => a.data.startDate.localeCompare(b.data.startDate))
    .slice(0, MAX_LIVE_CARDS);
  const drafts = periods.filter((item) => item.data.status === 'draft').slice(0, MAX_DRAFT_CARDS);
  return { live, drafts };
}

/** A stage in which members act: picking or marking preferences. */
export function isMemberStage(stage: HomeStage): boolean {
  return stage.kind === 'open' || stage.kind === 'rounds' || stage.kind === 'preferences';
}

/** Today falls inside the period's dates: it is "running now". */
export function isRunning(period: Period, today: LocalDate): boolean {
  return period.startDate <= today && today <= period.endDate;
}

/** Shifts with a place left that start in the next `hours`, soonest first, and how many more start later. */
export function emptySoon(
  shifts: readonly Item<ShiftDoc>[],
  now: Instant,
  hours = SOON_HOURS,
): { soon: Item<ShiftDoc>[]; later: number } {
  const until = now + hours * HOUR_MS;
  const ahead = shifts
    .filter((item) => isOpen(item.data) && item.data.startsAt >= now)
    .sort((a, b) => a.data.startsAt - b.data.startsAt);
  const soon = ahead.filter((item) => item.data.startsAt < until);
  return { soon, later: ahead.length - soon.length };
}

/** How many of a draft's four steps still miss something before it can be published. */
export function missingSteps(period: Period, shiftCount: number): number {
  return [shiftCount === 0, period.stages.length === 0, !period.feasibilityOk].filter(Boolean)
    .length;
}
