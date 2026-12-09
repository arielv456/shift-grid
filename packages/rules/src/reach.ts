// "nothing left to take": the member's missing minimums that no shift still open could meet. With
// more members than places this is normal, so the home stops asking for a pick it can't offer and
// the closing reminder skips the member. A coarse look on purpose — a free place the member isn't
// restricted from — not the full check: when unsure, the member is still asked, as before.
import type { MemberStatus } from './limits.ts';
import type { Instant } from './time/zone.ts';
import { matches, TOTAL_RULE_ID, type RuleSet } from './types.ts';

export type ReachShift = {
  startsAt: Instant;
  categoryIds: string[];
  assignedMemberIds: string[];
  headcount: number;
};

export type ReachInput = {
  /** The member's effective rules. */
  effective: RuleSet;
  status: Pick<MemberStatus, 'missing'>;
  /** The period's shifts the member is qualified for. */
  shifts: readonly ReachShift[];
  memberId: string;
  restrictedCategoryIds: readonly string[];
  now: Instant;
};

const isOpenTo = (input: ReachInput, shift: ReachShift): boolean =>
  shift.startsAt > input.now &&
  shift.assignedMemberIds.length < shift.headcount &&
  !shift.assignedMemberIds.includes(input.memberId) &&
  !shift.categoryIds.some((id) => input.restrictedCategoryIds.includes(id));

/** The rule IDs of `status.missing` (the total as `total`) that no open shift counts towards, in order. */
export function outOfReach(input: ReachInput): string[] {
  const open = input.shifts.filter((shift) => isOpenTo(input, shift));
  const counts = (ruleId: string, shift: ReachShift): boolean => {
    if (ruleId === TOTAL_RULE_ID) return true;
    const quota = input.effective.quotas.find((item) => item.id === ruleId);
    return quota !== undefined && matches(quota.selector, shift.categoryIds);
  };
  return input.status.missing
    .map((item) => item.ruleId)
    .filter((ruleId) => !open.some((shift) => counts(ruleId, shift)));
}
