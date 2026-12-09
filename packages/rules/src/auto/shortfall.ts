// The warning on the preferences screen (never a block): the member's `cannot` marks leave fewer
// shifts the solver could give them than one of their minimums. Pure, so the screen and any later server
// check give the same answer.
import type { Preference } from './candidates.ts';
import type { Instant } from '../time/zone.ts';
import { matches, TOTAL_RULE_ID, type RuleSet } from '../types.ts';

export type ShortfallShift = {
  id: string;
  startsAt: Instant;
  categoryIds: string[];
  assignedMemberIds: string[];
  headcount: number;
};

export type ShortfallInput = {
  /** The member's effective rules. */
  effective: RuleSet;
  /** The shifts the member marks (qualified only). */
  shifts: readonly ShortfallShift[];
  markOf: (shiftId: string) => Preference;
  memberId: string;
  restrictedCategoryIds: readonly string[];
  now: Instant;
};

const couldGet = (input: ShortfallInput, shift: ShortfallShift): boolean =>
  shift.startsAt > input.now &&
  !shift.categoryIds.some((id) => input.restrictedCategoryIds.includes(id)) &&
  (shift.assignedMemberIds.includes(input.memberId) ||
    shift.assignedMemberIds.length < shift.headcount);

/**
 * The first minimum the `cannot` marks push out of reach, when the shifts would have met it without them.
 * A shift counts when it has not started, the member is not restricted from it, and it is the member's or
 * has a free place. Quotas come first, since they name what is short; then the total.
 */
export function preferenceShortfall(input: ShortfallInput): { ruleId: string } | null {
  const { effective } = input;
  const isShort = shortOf(input);
  const quota = effective.quotas.find((item) =>
    isShort(item.min, (shift) => matches(item.selector, shift.categoryIds)),
  );
  if (quota) return { ruleId: quota.id };
  if (isShort(effective.total.min, () => true)) return { ruleId: TOTAL_RULE_ID };
  return null;
}

type Matching = (shift: ShortfallShift) => boolean;

/** Whether the `cannot` marks push a minimum out of reach that the shifts would have met without them. */
function shortOf(input: ShortfallInput): (min: number | null, matching: Matching) => boolean {
  const open = input.shifts.filter((shift) => couldGet(input, shift));
  const left = open.filter((shift) => input.markOf(shift.id) !== 'cannot');
  return (min, matching) => {
    if (min === null || min <= 0) return false;
    const after = left.filter(matching).length;
    return after < min && after < open.filter(matching).length;
  };
}
