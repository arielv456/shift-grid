// Gap filling: who can take an empty place. The same admin check the server runs sorts
// the members into those the assignment bends no rule for and those it does, with the reason shown first.
import { checkAssignment, type CheckInput, type CheckResult, type Failure } from './check.ts';
import { effectiveRules, memberStatus } from './limits.ts';
import {
  TOTAL_RULE_ID,
  matches,
  type HeldShift,
  type Member,
  type Override,
  type RuleSet,
  type Shift,
  type ShiftTime,
} from './types.ts';
import type { Instant } from './time/zone.ts';

export type Candidate = {
  member: Member;
  override: Override | null;
  /** The member's shifts in this period. */
  held: HeldShift[];
  /** Their shifts in the previous and next period. */
  adjacent: ShiftTime[];
};

export type RankedCandidate = {
  memberId: string;
  /** What the member still needs, the total first. */
  missing: { ruleId: string; deficit: number }[];
  /** Every rule the assignment would bend, in check order; empty for an eligible member. */
  warnings: Failure[];
};

export type Ranking = { eligible: RankedCandidate[]; notEligible: RankedCandidate[] };

/** An admin assigns outside any picking window, within one org. */
const AS_ADMIN: Pick<CheckInput, 'otherOrgs' | 'actor' | 'picking'> = {
  otherOrgs: [],
  actor: 'admin',
  picking: { open: false, reason: 'closed', at: null },
};

type RankInput = { rules: RuleSet; shift: Shift; candidates: Candidate[]; now: Instant };
type Keyed = { ranked: RankedCandidate; keys: number[] };

function adminCheck({ rules, shift, now }: RankInput, candidate: Candidate): CheckResult {
  const { override, member, held, adjacent } = candidate;
  return checkAssignment({ ...AS_ADMIN, rules, override, shift, member, held, adjacent, now });
}

/** Most missing first: the total, then the quota shifts, then whether this shift fills a quota. */
function needKeys(effective: RuleSet, missing: RankedCandidate['missing'], shift: Shift): number[] {
  const fillsQuota = missing.some((item) => {
    const quota = effective.quotas.find((rule) => rule.id === item.ruleId);
    return quota !== undefined && matches(quota.selector, shift.categoryIds);
  });
  const totalDeficit = missing.find((item) => item.ruleId === TOTAL_RULE_ID)?.deficit ?? 0;
  const quotaDeficit = missing
    .filter((item) => item.ruleId !== TOTAL_RULE_ID)
    .reduce((sum, item) => sum + item.deficit, 0);
  return [totalDeficit, quotaDeficit, fillsQuota ? 1 : 0];
}

function rankOne(input: RankInput, candidate: Candidate): Keyed[] {
  const result = adminCheck(input, candidate);
  if (!result.ok) return [];
  const effective = effectiveRules(input.rules, candidate.override);
  const { missing } = memberStatus(effective, candidate.held);
  const ranked = { memberId: candidate.member.id, missing, warnings: result.warnings };
  return [{ ranked, keys: needKeys(effective, missing, input.shift) }];
}

function byNeed(a: Keyed, b: Keyed): number {
  for (const [index, key] of a.keys.entries()) {
    const difference = (b.keys[index] ?? 0) - key;
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * Splits the members into eligible and not eligible for one shift. Eligible members come most-missing
 * first: the shifts still needed for the total, then whether this shift fills a quota they lack. Members
 * already on the shift are left out; a full shift has no candidates (FULL blocks admins too).
 * Otherwise the given order is kept, so the caller decides the tie-break (by name).
 */
export function rankCandidates(input: RankInput): Ranking {
  const ranked = input.candidates.flatMap((candidate) => rankOne(input, candidate));
  const eligible = ranked
    .filter((item) => item.ranked.warnings.length === 0)
    // Array.prototype.sort is stable, so equal keys keep the caller's order.
    .sort(byNeed)
    .map((item) => item.ranked);
  const notEligible = ranked
    .filter((item) => item.ranked.warnings.length > 0)
    .map((item) => item.ranked);
  return { eligible, notEligible };
}
