// When members pick and cancel on their own: in an `open` stage, in a parallel round, and in their
// own turn of a turns stage (whose state the caller reads and passes in). Pure: `now` is a parameter.
import type { Picking } from './check.ts';
import { publishedStatusAt, stageAt, type StageTime } from './period.ts';
import {
  parallelRound,
  roundCap,
  turnsPicking,
  type RoundsParams,
  type RoundsStage,
  type TurnContext,
} from './rounds/turns.ts';
import { hoursBetween, type Instant, type LocalDate } from './time/zone.ts';

const HOUR_MS = 3_600_000;

/** The stage fields picking depends on; the stored stage has more. */
export type PickingStage = StageTime &
  (
    | { method: 'open'; params: { perMemberCap: number | null } }
    | { method: 'rounds'; params: RoundsParams }
    | { method: 'preferences' | 'auto' | 'manual'; params: object }
  );

export type PickingPeriod = {
  status: 'draft' | 'scheduled' | 'active' | 'closed' | 'archived';
  endDate: LocalDate;
  stages: PickingStage[];
};

const SELF_SERVICE: readonly PickingStage['method'][] = ['open', 'rounds'];

/** The running stage if it is a turns stage: its round state decides who may pick. */
export function turnsStageAt(stages: PickingStage[], now: Instant): RoundsStage | null {
  const stage = stageAt(stages, now);
  return stage?.method === 'rounds' && stage.params.mode === 'turns' ? stage : null;
}

/** The next stage in which members pick or cancel on their own, for "picking opens on…". */
function nextSelfServiceStart(stages: PickingStage[], now: Instant): Instant | null {
  const next = stages
    .filter((stage) => SELF_SERVICE.includes(stage.method) && stage.startsAt > now)
    .map((stage) => stage.startsAt);
  return next.length > 0 ? Math.min(...next) : null;
}

const NOT_OPEN = { open: false, reason: 'closed', at: null } as const satisfies Picking;

/**
 * Whether a member may pick at `now`: only in a published period, inside an `open` stage, a
 * parallel round, or the member's own running turn. The status comes from the clock, so the answer does
 * not wait for the dispatcher's next tick. `turn` is required: in a turns stage, a caller that has not
 * read the round state passes `state: null` and gets "not your turn", never an open window.
 */
export function pickingAt(
  period: PickingPeriod,
  timeZone: string,
  now: Instant,
  turn: TurnContext,
): Picking {
  if (period.status === 'draft' || period.status === 'archived') return NOT_OPEN;
  const stage = activeStageAt(period, timeZone, now);
  if (stage?.method === 'open') {
    return { open: true, stageId: stage.id, cap: stage.params.perMemberCap };
  }
  if (stage?.method !== 'rounds')
    return { ...NOT_OPEN, at: nextSelfServiceStart(period.stages, now) };
  return roundsPicking(stage, turn, now, timeZone);
}

function roundsPicking(
  stage: RoundsStage,
  turn: TurnContext,
  now: Instant,
  timeZone: string,
): Picking {
  if (stage.params.mode === 'turns') return turnsPicking(stage, turn, now, timeZone);
  const round = parallelRound(stage, now);
  return { open: true, stageId: stage.id, cap: roundCap(stage.params, round), round };
}

/**
 * A member's pick the transaction would surely refuse with FULL, told from the shift as read just
 * before it, so a crowd on a full shift costs no transaction. Checks 1–4 keep their order: a closed
 * window or a started shift still gets its own code from the transaction. A member already on the shift
 * still goes through the transaction, which is where a pick that committed before its answer was lost is
 * answered. A place freed a moment after the read is missed, as if the pick had come a moment
 * earlier.
 */
export function isFullBeforePick(input: {
  shift: { startsAt: Instant; headcount: number; assignedMemberIds: string[] };
  memberId: string;
  picking: Picking;
  now: Instant;
}): boolean {
  const { shift, memberId, picking, now } = input;
  return (
    picking.open &&
    shift.startsAt > now &&
    !shift.assignedMemberIds.includes(memberId) &&
    shift.assignedMemberIds.length >= shift.headcount
  );
}

export type CancelBlock =
  | { code: 'CANCEL_STAGE'; params: { at: Instant | null } }
  | { code: 'CANCEL_CUTOFF'; params: { hours: number } }
  | { code: 'SHIFT_STARTED'; params: Record<string, never> };

/** The stage running now in a period that is published and active, or null. */
function activeStageAt(period: PickingPeriod, timeZone: string, now: Instant): PickingStage | null {
  const isPublished = period.status !== 'draft' && period.status !== 'archived';
  return isPublished && publishedStatusAt(period, timeZone, now) === 'active'
    ? stageAt(period.stages, now)
    : null;
}

export type CancelInput = {
  period: PickingPeriod;
  timeZone: string;
  shiftStartsAt: Instant;
  cutoffHours: number;
  now: Instant;
};

/**
 * Self-cancel: only inside an `open` or `rounds` stage and only until
 * `selfCancelCutoffHours` before the shift starts (0 = until the start). Null when it is allowed.
 * The block names what is left — a swap, a giveaway or the admins — in the UI's copy.
 */
export function selfCancelBlock(input: CancelInput): CancelBlock | null {
  const { period, timeZone, shiftStartsAt, cutoffHours, now } = input;
  if (shiftStartsAt <= now) return { code: 'SHIFT_STARTED', params: {} };
  const stage = activeStageAt(period, timeZone, now);
  if (stage === null || !SELF_SERVICE.includes(stage.method)) {
    return { code: 'CANCEL_STAGE', params: { at: nextSelfServiceStart(period.stages, now) } };
  }
  if (hoursBetween(now, shiftStartsAt) < cutoffHours) {
    return { code: 'CANCEL_CUTOFF', params: { hours: cutoffHours } };
  }
  return null;
}

/**
 * Until when a member may still cancel a shift they may cancel now ("you can cancel until…"): the end
 * of the running stage or the cutoff before the shift, whichever comes first. Null when they may not.
 */
export function selfCancelUntil(input: Parameters<typeof selfCancelBlock>[0]): Instant | null {
  if (selfCancelBlock(input) !== null) return null;
  const stage = stageAt(input.period.stages, input.now);
  const cutoff = input.shiftStartsAt - input.cutoffHours * HOUR_MS;
  return stage === null ? cutoff : Math.min(stage.endsAt, cutoff);
}
