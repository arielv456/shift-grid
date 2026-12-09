// "nothing left to take" on the member's home: which missing minimums no open shift could
// meet, from the rules engine, and the status the home asks from — the missing list without them.
import { outOfReach, type Instant, type MemberStatus, type RuleSet } from '@shift-grid/rules';
import { markableShifts } from './preferences.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

export type Reach = {
  /** Rule IDs (the total as `total`) still missing that no open shift counts towards. */
  stuck: string[];
  /** The status with only what the member can still pick in its missing list. */
  asked: MemberStatus;
  /** True when minimums are missing and none of them can be met any more. */
  isNothingLeft: boolean;
};

type ReachOf = {
  data: MemberPeriodData;
  effective: RuleSet;
  status: MemberStatus;
  memberId: string;
  now: Instant;
};

export function reachOf({ data, effective, status, memberId, now }: ReachOf): Reach {
  const stuck = outOfReach({
    effective,
    status,
    shifts: markableShifts(data).map((item) => item.data),
    memberId,
    restrictedCategoryIds: data.secret?.restrictionCategoryIds ?? [],
    now,
  });
  const missing = status.missing.filter((item) => !stuck.includes(item.ruleId));
  const asked = { ...status, missing };
  return { stuck, asked, isNothingLeft: !status.complete && missing.length === 0 };
}
