// What a member sees: which period is "now", what the home screen says in each stage, and what
// each shift on the board shows. The same check as the server's explains a blocked shift; the server
// still decides on every pick. Pure: `now` and the time zone are parameters.
import { checkAssignment, failureOf, type CheckInput, type Failure } from './check.ts';
import { publishedStatusAt, stageAt, type PublishedStatus } from './period.ts';
import type { PickingPeriod, PickingStage } from './picking.ts';
import type { RoundsStage } from './rounds/turns.ts';
import type { Instant, LocalDate } from './time/zone.ts';
import type { HeldShift } from './types.ts';

/** A published period as the member's screens need it. */
export type MemberPeriod = PickingPeriod & { startDate: LocalDate };

/**
 * The period the home screen and the board are about: the one running now, else the next one to
 * open, else the latest one whose shifts are not over. Null when there is none.
 */
export function currentPeriod<P extends MemberPeriod>(
  periods: { id: string; data: P }[],
  timeZone: string,
  now: Instant,
): { id: string; data: P } | null {
  const visible = visiblePeriods(periods, timeZone, now);
  const pick = (status: PublishedStatus): Visible<P>[] =>
    visible.filter((entry) => entry.status === status).sort(byStart);
  const found = pick('active')[0] ?? pick('scheduled')[0] ?? pick('closed').at(-1);
  return found?.item ?? null;
}

type Visible<P> = { item: { id: string; data: P }; status: PublishedStatus };

function visiblePeriods<P extends MemberPeriod>(
  periods: { id: string; data: P }[],
  timeZone: string,
  now: Instant,
): Visible<P>[] {
  return periods
    .filter((item) => item.data.status !== 'draft')
    .map((item) => ({ item, status: publishedStatusAt(item.data, timeZone, now) }))
    .filter((entry) => entry.status !== 'archived');
}

const byStart = (a: Visible<MemberPeriod>, b: Visible<MemberPeriod>): number =>
  a.item.data.startDate.localeCompare(b.item.data.startDate) || a.item.id.localeCompare(b.item.id);

/** "varies by stage". A rounds stage's card depends on its mode and, in turns, its round state. */
export type HomeStage =
  | { kind: 'none' }
  /** Published, picking still ahead: "picking opens on…". */
  | { kind: 'before'; opensAt: Instant }
  | { kind: 'open'; stageId: string; cap: number | null; endsAt: Instant }
  | { kind: 'rounds'; stage: RoundsStage; endsAt: Instant }
  | { kind: 'preferences'; endsAt: Instant }
  /** An `auto` or `manual` stage, between stages, or no picking at all: "the admin is assigning now". */
  | { kind: 'assigning' }
  /** Every stage is over: just the member's shifts. */
  | { kind: 'closed' };

export function homeStage(period: PickingPeriod | null, timeZone: string, now: Instant): HomeStage {
  if (period === null || period.status === 'draft') return { kind: 'none' };
  const status = publishedStatusAt(period, timeZone, now);
  if (status === 'closed' || status === 'archived') return { kind: 'closed' };
  const stage = stageAt(period.stages, now);
  return stage === null ? betweenStages(period, now) : stageCard(stage);
}

function stageCard(stage: PickingStage): HomeStage {
  if (stage.method === 'open') {
    const { id: stageId, endsAt } = stage;
    return { kind: 'open', stageId, cap: stage.params.perMemberCap, endsAt };
  }
  if (stage.method === 'rounds') return { kind: 'rounds', stage, endsAt: stage.endsAt };
  if (stage.method === 'preferences') return { kind: 'preferences', endsAt: stage.endsAt };
  return { kind: 'assigning' };
}

/** Between stages, or before the first one: is there still a stage in which members pick themselves? */
function betweenStages(period: PickingPeriod, now: Instant): HomeStage {
  const opensAt = period.stages
    .filter((item) => item.method === 'open' && item.startsAt > now)
    .map((item) => item.startsAt);
  const hasPicked = period.stages.some((item) => item.method === 'open' && item.startsAt <= now);
  if (opensAt.length > 0 && !hasPicked) return { kind: 'before', opensAt: Math.min(...opensAt) };
  return { kind: 'assigning' };
}

/** What one shift on the board shows. */
export type BoardStatus =
  | { kind: 'mine' }
  | { kind: 'free'; left: number }
  | { kind: 'full' }
  | { kind: 'blocked'; failure: Failure };

/** Yours, full, free with the places left, or blocked with the first rule that stops the pick. */
export function boardStatus(input: CheckInput): BoardStatus {
  const { shift, member } = input;
  if (shift.assignedMemberIds.includes(member.id)) return { kind: 'mine' };
  const left = shift.headcount - shift.assignedMemberIds.length;
  if (left <= 0) return { kind: 'full' };
  const result = checkAssignment(input);
  if (result.ok) return { kind: 'free', left };
  return { kind: 'blocked', failure: failureOf(result) };
}

/** A member-state item, as far as the check reads it. */
export type StateItem = {
  shiftId: string;
  startsAt: Instant;
  endsAt: Instant;
  date: LocalDate;
  categoryIds: string[];
  stageId: string | null;
};

/** A member-state item as a held shift of the check. */
export function heldOf(items: StateItem[]): HeldShift[] {
  return items.map(({ shiftId, startsAt, endsAt, date, categoryIds, stageId }) => ({
    id: shiftId,
    startsAt,
    endsAt,
    date,
    categoryIds,
    stageId,
  }));
}
