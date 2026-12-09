// Everything the member's home and board read, live: the current period and its shifts, the
// member's own state, override and qualifications, the catalogue names, and the member's shifts in the
// neighbouring periods (REST and CONSECUTIVE cross the boundary), and in a turns stage its round
// state (whose turn it is). A member reads only published periods, so the query names the
// published statuses.
import {
  currentPeriod,
  parseCategory,
  parseMemberPrivate,
  parseMemberState,
  parseOverride,
  parsePeriod,
  parsePost,
  parseQualification,
  parseRoundState,
  parseShift,
  PUBLISHED_STATUSES,
  turnsStageAt,
  type Period,
} from '@shift-grid/rules';
import { where } from 'firebase/firestore';
import { useCollection, useDocument, type Loaded } from '../data/useFirestore.ts';
import { useOrg } from '../org/OrgContext.ts';
import {
  combine,
  neighbourShifts,
  type MemberPeriodData,
  type Parts,
} from './memberPeriodParts.ts';

export type { MemberPeriodData } from './memberPeriodParts.ts';

/** An archived period is history; the member's screens look at the others. */
const CURRENT_STATUSES = PUBLISHED_STATUSES.filter((status) => status !== 'archived');

function useCurrentPeriods(orgPath: string) {
  return useCollection(
    `${orgPath}/periods`,
    parsePeriod,
    [where('status', 'in', CURRENT_STATUSES)],
    'current',
  );
}

type Path = string | null;

function useParts(orgPath: string, memberId: string, base: Path, roundPath: Path): Parts {
  return {
    shifts: useCollection(base && `${base}/shifts`, parseShift),
    state: useDocument(base && `${base}/memberStates/${memberId}`, parseMemberState),
    override: useDocument(base && `${base}/overrides/${memberId}`, parseOverride),
    secret: useDocument(`${orgPath}/memberPrivate/${memberId}`, parseMemberPrivate),
    posts: useCollection(`${orgPath}/posts`, parsePost),
    categories: useCollection(`${orgPath}/categories`, parseCategory),
    qualifications: useCollection(`${orgPath}/qualifications`, parseQualification),
    round: useDocument(roundPath, parseRoundState),
  };
}

/** The member's shifts in the periods before and after (REST and CONSECUTIVE cross the boundary). */
function useNeighbours(orgPath: string, memberId: string, period: Period | undefined) {
  const at = (id: string | null | undefined): string | null =>
    id ? `${orgPath}/periods/${id}/memberStates/${memberId}` : null;
  const prevId = period?.prevPeriodId;
  const nextId = period?.nextPeriodId;
  const prev = useDocument(at(prevId), parseMemberState);
  const next = useDocument(at(nextId), parseMemberState);
  return [prevId ? neighbourShifts(prev) : [], nextId ? neighbourShifts(next) : []];
}

/** The member's current period with everything around it; `data` is null when there is no period. */
export function useMemberPeriod(now: number): Loaded<MemberPeriodData | null> {
  const { orgId, org, membership } = useOrg();
  const { memberId } = membership;
  const orgPath = `orgs/${orgId}`;
  const periods = useCurrentPeriods(orgPath);
  const chosen = periods.status === 'ready' ? currentPeriod(periods.data, org.timezone, now) : null;
  const base = chosen ? `${orgPath}/periods/${chosen.id}` : null;
  const turns = chosen ? turnsStageAt(chosen.data.stages, now) : null;
  const roundPath = base && turns ? `${base}/rounds/${turns.id}` : null;
  const parts = useParts(orgPath, memberId, base, roundPath);
  const adjacent = useNeighbours(orgPath, memberId, chosen?.data);
  if (periods.status !== 'ready') return periods;
  if (!chosen) return { status: 'ready', data: null };
  return combine(chosen, parts, adjacent, turns !== null);
}
