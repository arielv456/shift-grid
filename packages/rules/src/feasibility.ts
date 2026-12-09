// Feasibility: can the period's rules be met by the shifts on offer? Runs on every draft change and
// before publishing. An error blocks publishing; a warning does not. Results are codes and params (admins only).
import { effectiveRules } from './limits.ts';
import type { Instant } from './time/zone.ts';
import { matches, own, TOTAL_RULE_ID, type Member, type Override, type RuleSet } from './types.ts';

/** Every feasibility code. */
export const FEASIBILITY_CODES = [
  'SETTINGS_INCOMPLETE',
  'QUOTA_SUPPLY',
  'TOTAL_SUPPLY',
  'WILL_STAY_EMPTY',
  'MINIMUMS_OVER_TOTAL',
  'MEMBER_CANNOT_MEET',
  'NO_QUALIFIED',
  'STAGE_IN_PAST',
  'NO_SHIFTS',
  'NO_STAGES',
] as const;
export type FeasibilityCode = (typeof FEASIBILITY_CODES)[number];

export type FeasibilityIssue = {
  level: 'error' | 'warning';
  code: FeasibilityCode;
  ruleId?: string;
  params: Record<string, string | number>;
};

export type FeasibilityInput = {
  rules: RuleSet;
  /** Active members only, no-login members included. */
  members: Member[];
  overrides: Record<string, Override>;
  shifts: {
    postId: string;
    headcount: number;
    categoryIds: string[];
    requiredQualificationIds: string[];
  }[];
  stages: { id: string; startsAt: Instant; endsAt: Instant }[];
  /** `null` = the admin has not set the self-cancel rule yet. */
  selfCancelCutoffHours: number | null;
  /** True for a draft about to be published; false for a published period whose rules are being edited. */
  isPublishing: boolean;
  now: Instant;
};

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

type Params = FeasibilityIssue['params'];

function issue(
  level: FeasibilityIssue['level'],
  code: FeasibilityCode,
  params: Params,
  ruleId?: string,
): FeasibilityIssue {
  return ruleId === undefined ? { level, code, params } : { level, code, ruleId, params };
}

const placesOf = (shifts: FeasibilityInput['shifts']): number =>
  sum(shifts.map((shift) => shift.headcount));

// More members than places is normal in a rotation: not everyone serves every period. So a shortage is a
// warning, never a block — the solver's minimums are soft, and the member home says when nothing is left
// to take.
function quotaSupplyIssues(input: FeasibilityInput, effective: RuleSet[]): FeasibilityIssue[] {
  return input.rules.quotas.flatMap((quota) => {
    const needed = sum(
      effective.map((rules) => rules.quotas.find((q) => q.id === quota.id)?.min ?? 0),
    );
    const offered = placesOf(input.shifts.filter((s) => matches(quota.selector, s.categoryIds)));
    return needed > offered
      ? [issue('warning', 'QUOTA_SUPPLY', { needed, offered }, quota.id)]
      : [];
  });
}

function totalSupplyIssues(input: FeasibilityInput, effective: RuleSet[]): FeasibilityIssue[] {
  const needed = sum(effective.map((rules) => rules.total.min ?? 0));
  const offered = placesOf(input.shifts);
  return needed > offered
    ? [issue('warning', 'TOTAL_SUPPLY', { needed, offered }, TOTAL_RULE_ID)]
    : [];
}

/**
 * The quota minimums of one member add up to more than their total maximum: "keep room" would
 * then block their every pick. Selectors can overlap, so this is a warning, not an error.
 */
function squeezedIssues(effective: RuleSet[]): FeasibilityIssue[] {
  const members = effective.filter(
    (rules) =>
      rules.total.max !== null && sum(rules.quotas.map((q) => q.min ?? 0)) > rules.total.max,
  ).length;
  return members > 0 ? [issue('warning', 'MINIMUMS_OVER_TOTAL', { members })] : [];
}

/** With no maximum for someone, every place can in principle be taken. */
function emptyPlaceIssues(input: FeasibilityInput, effective: RuleSet[]): FeasibilityIssue[] {
  const everyoneCapped = effective.every((rules) => rules.total.max !== null);
  const capacity = sum(effective.map((rules) => rules.total.max ?? 0));
  const places = placesOf(input.shifts);
  return everyoneCapped && capacity < places
    ? [issue('warning', 'WILL_STAY_EMPTY', { capacity, places })]
    : [];
}

function supplyIssues(input: FeasibilityInput, effective: RuleSet[]): FeasibilityIssue[] {
  return [
    ...quotaSupplyIssues(input, effective),
    ...totalSupplyIssues(input, effective),
    ...squeezedIssues(effective),
    ...emptyPlaceIssues(input, effective),
  ];
}

function cannotMeetIssues(input: FeasibilityInput, effective: RuleSet[]): FeasibilityIssue[] {
  return input.members.flatMap((member, index) =>
    (effective[index]?.quotas ?? []).flatMap((quota) => {
      const blocked = quota.selector.every((id) => member.restrictedCategoryIds.includes(id));
      return (quota.min ?? 0) > 0 && blocked
        ? [issue('warning', 'MEMBER_CANNOT_MEET', { memberId: member.id }, quota.id)]
        : [];
    }),
  );
}

function noQualifiedIssues(input: FeasibilityInput): FeasibilityIssue[] {
  const posts = new Map(
    input.shifts.map((shift) => [shift.postId, shift.requiredQualificationIds]),
  );
  return [...posts].flatMap(([postId, required]) => {
    const someone = input.members.some((member) =>
      required.every((id) => member.qualificationIds.includes(id)),
    );
    return someone ? [] : [issue('warning', 'NO_QUALIFIED', { postId })];
  });
}

/**
 * A stage that starts in the past blocks publishing. In a period that is already published, a running or
 * ended stage is the schedule at work, not a problem.
 */
function stageIssues(input: FeasibilityInput): FeasibilityIssue[] {
  if (!input.isPublishing) return [];
  return input.stages
    .filter((stage) => stage.startsAt < input.now)
    .map((stage) => issue('error', 'STAGE_IN_PAST', { stageId: stage.id }));
}

/**
 * A draft with no shifts or no stage gives members nothing to pick from. Said here, so publishing is
 * closed before the click and the editor says why. For publishing only: a published period keeps
 * its stages and shifts.
 */
function emptyIssues(input: FeasibilityInput): FeasibilityIssue[] {
  if (!input.isPublishing) return [];
  return [
    ...(input.shifts.length === 0 ? [issue('error', 'NO_SHIFTS', {})] : []),
    ...(input.stages.length === 0 ? [issue('error', 'NO_STAGES', {})] : []),
  ];
}

const settingsIssues = (input: FeasibilityInput): FeasibilityIssue[] =>
  input.selfCancelCutoffHours === null
    ? [issue('error', 'SETTINGS_INCOMPLETE', { setting: 'selfCancelCutoffHours' })]
    : [];

const effectiveOfMembers = (input: FeasibilityInput): RuleSet[] =>
  input.members.map((member) =>
    effectiveRules(input.rules, own(input.overrides, member.id) ?? null),
  );

/** Every feasibility issue of a period. Errors first, each group in a fixed order. */
export function feasibility(input: FeasibilityInput): FeasibilityIssue[] {
  const effective = effectiveOfMembers(input);
  const all = [
    ...settingsIssues(input),
    ...emptyIssues(input),
    ...supplyIssues(input, effective),
    ...cannotMeetIssues(input, effective),
    ...noQualifiedIssues(input),
    ...stageIssues(input),
  ];
  return [
    ...all.filter((item) => item.level === 'error'),
    ...all.filter((item) => item.level === 'warning'),
  ];
}

/** Publishing is blocked while any error remains. */
export function canPublish(issues: FeasibilityIssue[]): boolean {
  return issues.every((issue) => issue.level !== 'error');
}
