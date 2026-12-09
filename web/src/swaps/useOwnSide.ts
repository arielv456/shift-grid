// The pre-check of the member's own side of a swap, in words: what each swap card and list row
// shows before the member acts. The server checks both sides again.
import type { ShiftDoc } from '@shift-grid/rules';
import type { Item } from '../data/useFirestore.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { ownSide, refusalText } from './swapCheck.ts';

/** Null when the member's side fits; otherwise the refusal, short (a chip) and long (a sentence). */
export type Refused = { chip: string; text: string } | null;

type OwnSideCheck = (gives: Item<ShiftDoc> | null, takes: Item<ShiftDoc>, from: string) => Refused;

export function useOwnSide({ data, now }: { data: MemberPeriodData; now: number }): OwnSideCheck {
  const { org, membership } = useOrg();
  const memberId = membership.memberId;
  return (gives, takes, takesFrom) => {
    const verdict = ownSide({ data, org, memberId, gives, takes, takesFrom, now });
    return verdict.ok ? null : refusalText(verdict, data, org.timezone);
  };
}
