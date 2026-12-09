// The assignment check. The same function answers in the browser (why is this blocked), on the server
// (may this pick happen) and for drafts. The order of the checks is part of the contract: do not reorder.
import { effectiveRules, reserveBlock } from './limits.ts';
import { daysBetween, hoursBetween, type Instant } from './time/zone.ts';
import {
  matches,
  type HeldShift,
  type Member,
  type Override,
  type RuleSet,
  type Shift,
  type ShiftTime,
} from './types.ts';

/** Every assignment-check code, in the order the checks run. */
export const CHECK_CODES = [
  'PERIOD_CLOSED',
  'SHIFT_STARTED',
  'ALREADY_MINE',
  'FULL',
  'NOT_QUALIFIED',
  'RESTRICTED',
  'STAGE_CAP',
  'TOTAL_MAX',
  'QUOTA_MAX',
  'RESERVE',
  'OVERLAP',
  'REST',
  'CONSECUTIVE',
] as const;
export type CheckCode = (typeof CHECK_CODES)[number];

/** A failed check: the code, the rule it came from when there is one, and values for the message. */
export type Failure = {
  code: CheckCode | 'OTHER_ORG_OVERLAP';
  ruleId?: string;
  params: Record<string, string | number | null>;
};

type FailureOf<C> = { code: C; ruleId?: string; params: Failure['params'] };

/** A failure as its own object: drops the `ok` of a result and an absent `ruleId`. */
export function failureOf<C extends string>(
  failure: Omit<FailureOf<C>, 'ruleId'> & { ruleId?: string | undefined },
): FailureOf<C> {
  const { code, params, ruleId } = failure;
  return ruleId === undefined ? { code, params } : { code, ruleId, params };
}

/**
 * `ok` with warnings: the assignment may go ahead; a member sees an overlap in another org, an
 * admin sees every rule the assignment bends and confirms.
 */
export type CheckResult = { ok: true; warnings: Failure[] } | ({ ok: false } & Failure);

/**
 * Whether members may pick right now. The stage logic computes this; the check only reads it.
 * `round` is set inside a round of a `rounds` stage: the cap is the round's, and a pick records it.
 */
export type Picking =
  | { open: true; stageId: string; cap: number | null; round?: number }
  | { open: false; reason: 'closed' | 'notYourTurn'; at: Instant | null };

export type CheckInput = {
  rules: RuleSet;
  override: Override | null;
  shift: Shift;
  member: Member;
  /** The member's shifts in this period. */
  held: HeldShift[];
  /** The member's shifts in the previous and next period: they count for overlap, rest and consecutive. */
  adjacent: ShiftTime[];
  /** The member's shifts in their other orgs; an overlap there is only a warning. */
  otherOrgs: { startsAt: Instant; endsAt: Instant }[];
  /**
   * `member`: a self-pick. `admin`: checks 1, 2 and 7 don't apply and 5, 6, 8–13 become warnings.
   * `draft`: an auto-assign draft; 1, 2, 7 and RESERVE don't apply, the rest are hard.
   * `swap`: one side of a swap on the state after it; 1 and 7 don't apply, the rest are hard.
   */
  actor: 'member' | 'admin' | 'draft' | 'swap';
  now: Instant;
  picking: Picking;
};

const fail = (code: CheckCode, params: Failure['params'] = {}, ruleId?: string): Failure =>
  ruleId === undefined ? { code, params } : { code, ruleId, params };

const overlaps = (a: { startsAt: Instant; endsAt: Instant }, b: typeof a): boolean =>
  a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/** Checks 1–2: only a member's own pick depends on the window and on the shift not having started. */
function checkWindow(input: CheckInput): Failure | null {
  // A swap has its own window (the cutoff before the earlier shift), but never a started shift.
  if (input.actor === 'swap')
    return input.shift.startsAt <= input.now ? fail('SHIFT_STARTED') : null;
  if (input.actor !== 'member') return null;
  const { picking, shift, now } = input;
  if (!picking.open) return fail('PERIOD_CLOSED', { reason: picking.reason, at: picking.at });
  if (shift.startsAt <= now) return fail('SHIFT_STARTED');
  return null;
}

/** Checks 3–4: these block everyone, admins included. */
function checkPlace({ shift, member }: CheckInput): Failure | null {
  if (shift.assignedMemberIds.includes(member.id)) return fail('ALREADY_MINE');
  if (shift.assignedMemberIds.length >= shift.headcount) return fail('FULL');
  return null;
}

/** Checks 5–6: who the member is. */
function checkPerson({ shift, member }: CheckInput): Failure[] {
  const failures: Failure[] = [];
  const missing = shift.requiredQualificationIds.find(
    (id) => !member.qualificationIds.includes(id),
  );
  if (missing !== undefined) failures.push(fail('NOT_QUALIFIED', { qualificationId: missing }));
  const restricted = shift.categoryIds.find((id) => member.restrictedCategoryIds.includes(id));
  if (restricted !== undefined) failures.push(fail('RESTRICTED', { categoryId: restricted }));
  return failures;
}

/**
 * Check 7: the stage's cap counts the picks from this stage that the member holds now. In rounds
 * the cap is the round's, and the refusal says so ("Up to {n} this round").
 */
function checkStageCap({ picking, held, actor }: CheckInput): Failure | null {
  if (actor !== 'member' || !picking.open || picking.cap === null) return null;
  const fromStage = held.filter((shift) => shift.stageId === picking.stageId).length;
  if (fromStage < picking.cap) return null;
  return fail(
    'STAGE_CAP',
    picking.round === undefined ? { cap: picking.cap } : { cap: picking.cap, round: picking.round },
  );
}

/** Check 9: each quota the shift falls in, counted over what the member holds. */
function quotaFailures({ held, shift }: CheckInput, effective: RuleSet): Failure[] {
  return effective.quotas.flatMap((quota) => {
    if (quota.max === null || !matches(quota.selector, shift.categoryIds)) return [];
    const count = held.filter((other) => matches(quota.selector, other.categoryIds)).length;
    return count + 1 > quota.max
      ? [fail('QUOTA_MAX', { max: quota.max, label: quota.label }, quota.id)]
      : [];
  });
}

/** Checks 8–10: the member's counts against the effective limits. */
function checkCounts(input: CheckInput, effective: RuleSet): Failure[] {
  const { held, shift, actor } = input;
  const failures: Failure[] = [];
  if (effective.total.max !== null && held.length + 1 > effective.total.max) {
    failures.push(fail('TOTAL_MAX', { max: effective.total.max }));
  }
  failures.push(...quotaFailures(input, effective));
  const reserve = actor === 'draft' ? null : reserveBlock(effective, held, shift.categoryIds);
  if (reserve) failures.push(fail('RESERVE', { label: reserve.label }, reserve.ruleId));
  return failures;
}

/** Hours between two shifts that do not overlap, whichever comes first. */
const gapHours = (shift: ShiftTime, other: ShiftTime): number =>
  other.endsAt <= shift.startsAt
    ? hoursBetween(other.endsAt, shift.startsAt)
    : hoursBetween(shift.endsAt, other.startsAt);

/** Check 12. A gap exactly equal to restHours is allowed. */
function restFailures(shift: Shift, others: ShiftTime[], effective: RuleSet): Failure[] {
  const tooClose = others.find(
    (other) => !overlaps(shift, other) && gapHours(shift, other) < effective.restHours,
  );
  return tooClose ? [fail('REST', { restHours: effective.restHours, shiftId: tooClose.id })] : [];
}

/** Check 13: each no-consecutive rule on its own. */
function consecutiveFailures(shift: Shift, others: ShiftTime[], effective: RuleSet): Failure[] {
  return effective.noConsecutive.flatMap((rule) => {
    if (!matches(rule.selector, shift.categoryIds)) return [];
    const next = others.find(
      (other) =>
        matches(rule.selector, other.categoryIds) &&
        Math.abs(daysBetween(shift.date, other.date)) === 1,
    );
    return next ? [fail('CONSECUTIVE', { shiftId: next.id }, rule.id)] : [];
  });
}

/** Checks 11–13: time against the member's other shifts, in this period and the adjacent ones. */
function checkTimes(input: CheckInput, effective: RuleSet): Failure[] {
  const { shift } = input;
  const others: ShiftTime[] = [...input.held, ...input.adjacent];
  const overlapping = others.find((other) => overlaps(shift, other));
  return [
    ...(overlapping ? [fail('OVERLAP', { shiftId: overlapping.id })] : []),
    ...restFailures(shift, others, effective),
    ...consecutiveFailures(shift, others, effective),
  ];
}

/** Checks 5–13 in order: 5–6 (person), 7 (cap), 8–10 (counts), 11–13 (times). */
function orderedFailures(input: CheckInput): Failure[] {
  const effective = effectiveRules(input.rules, input.override);
  const cap = checkStageCap(input);
  return [
    ...checkPerson(input),
    ...(cap ? [cap] : []),
    ...checkCounts(input, effective),
    ...checkTimes(input, effective),
  ];
}

/**
 * For a member and a draft the first failure in check order is returned; an admin gets a warning for
 * every rule the assignment bends (each quota and each no-consecutive rule on its own).
 */
export function checkAssignment(input: CheckInput): CheckResult {
  const blocking = checkWindow(input) ?? checkPlace(input);
  if (blocking) return { ok: false, ...blocking };
  const ordered = orderedFailures(input);
  if (input.actor === 'admin') return { ok: true, warnings: ordered };
  const first = ordered[0];
  if (first) return { ok: false, ...first };
  // Only the member picking for themself is told about their other orgs.
  const elsewhere =
    input.actor === 'member' && input.otherOrgs.some((other) => overlaps(input.shift, other));
  return { ok: true, warnings: elsewhere ? [{ code: 'OTHER_ORG_OVERLAP', params: {} }] : [] };
}
