// Effective limits and member status. Everything else in the engine works on the effective rules.
import {
  matches,
  own,
  TOTAL_RULE_ID,
  type Limit,
  type Override,
  type Quota,
  type RuleSet,
} from './types.ts';

function smaller(min: number | null, max: number | null): number | null {
  return min !== null && max !== null ? Math.min(min, max) : min;
}

/**
 * The limits that apply to one member: overrides replace the period's limits, then the clamp —
 * total.min never exceeds total.max, and no quota minimum exceeds the total maximum. So a `total {0,0}`
 * exemption leaves nothing missing.
 */
export function effectiveRules(rules: RuleSet, override: Override | null): RuleSet {
  const total: Limit = override?.total ?? rules.total;
  const clampedTotal = { min: smaller(total.min, total.max), max: total.max };
  return {
    ...rules,
    total: clampedTotal,
    quotas: rules.quotas.map((quota) => {
      const limit: Limit = own(override?.quotas ?? {}, quota.id) ?? quota;
      return { ...quota, min: smaller(limit.min, clampedTotal.max), max: limit.max };
    }),
  };
}

export type MemberStatus = {
  count: number;
  byQuota: {
    ruleId: string;
    count: number;
    min: number | null;
    max: number | null;
    met: boolean;
  }[];
  /** What is still needed, the total first and then the quotas in rule order. */
  missing: { ruleId: string; deficit: number }[];
  /** True when every effective minimum is met. */
  complete: boolean;
};

type Counted = { categoryIds: string[] }[];

const countIn = (held: Counted, selector: Quota['selector']): number =>
  held.filter((shift) => matches(selector, shift.categoryIds)).length;

function quotaStatus(quota: Quota, held: Counted): MemberStatus['byQuota'][number] {
  const count = countIn(held, quota.selector);
  const { min, max } = quota;
  return { ruleId: quota.id, count, min, max, met: min === null || count >= min };
}

/** What a member still needs and may still take. `effective` must already be the member's effective rules; `held` are their shifts' categories. */
export function memberStatus(effective: RuleSet, held: Counted): MemberStatus {
  const count = held.length;
  const byQuota = effective.quotas.map((quota) => quotaStatus(quota, held));
  const totalDeficit = Math.max(0, (effective.total.min ?? 0) - count);
  const missing = [
    ...(totalDeficit > 0 ? [{ ruleId: TOTAL_RULE_ID, deficit: totalDeficit }] : []),
    ...byQuota
      .filter((quota) => !quota.met)
      .map((quota) => ({ ruleId: quota.ruleId, deficit: (quota.min ?? 0) - quota.count })),
  ];
  return { count, byQuota, missing, complete: missing.length === 0 };
}

/** Shifts the quota still needs after taking one with these categories. */
function quotaNeed(quota: Quota, held: Counted, categoryIds: string[]): number {
  if (quota.min === null) return 0;
  const afterThis = countIn(held, quota.selector) + (matches(quota.selector, categoryIds) ? 1 : 0);
  return Math.max(0, quota.min - afterThis);
}

/**
 * "keep room": would taking a shift with these categories make one of the member's minimums
 * impossible? Returns the first quota that would be squeezed out, or null.
 */
export function reserveBlock(
  effective: RuleSet,
  held: Counted,
  categoryIds: string[],
): { ruleId: string; label: string } | null {
  if (effective.total.max === null) return null;
  const room = effective.total.max - (held.length + 1);
  const needOf = (quota: Quota): number => quotaNeed(quota, held, categoryIds);
  const totalNeed = effective.quotas.reduce((sum, quota) => sum + needOf(quota), 0);
  if (totalNeed <= room) return null;
  const first = effective.quotas.find((quota) => needOf(quota) > 0);
  return first ? { ruleId: first.id, label: first.label } : null;
}
