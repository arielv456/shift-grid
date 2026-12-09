// What the period's page reads: the period, its shifts, its stored feasibility and violations, and
// the org lists its steps need. `watched` are the reads a change shows up in.
import {
  parseCategory,
  parseFeasibility,
  parseMember,
  parsePeriod,
  parsePost,
  parseShift,
  parseShiftType,
  parseViolationsDoc,
  type Period,
} from '@shift-grid/rules';
import { readyParts, useCollection, useDocument } from '../../data/useFirestore.ts';

function useOrgLists(orgId: string) {
  return {
    categories: useCollection(`orgs/${orgId}/categories`, parseCategory),
    posts: useCollection(`orgs/${orgId}/posts`, parsePost),
    members: useCollection(`orgs/${orgId}/members`, parseMember),
    shiftTypes: useCollection(`orgs/${orgId}/shiftTypes`, parseShiftType),
  };
}

function usePeriodParts(orgId: string, periodId: string) {
  const base = `orgs/${orgId}/periods/${periodId}`;
  return {
    period: useDocument(base, parsePeriod),
    shifts: useCollection(`${base}/shifts`, parseShift),
    feasibility: useDocument(`${base}/admin/feasibility`, parseFeasibility),
    violations: useDocument(`${base}/admin/violations`, parseViolationsDoc),
    ...useOrgLists(orgId),
  };
}

type PeriodReady = ReturnType<typeof readyParts<ReturnType<typeof usePeriodParts>>>;

export function usePeriodData(
  orgId: string,
  periodId: string,
): { ready: PeriodReady; watched: unknown[] } {
  const parts = usePeriodParts(orgId, periodId);
  return { ready: readyParts(parts), watched: [parts.period, parts.shifts, parts.violations] };
}

/** The page's reads once they have arrived and the period exists. */
export type PeriodData = Exclude<PeriodReady, 'loading' | 'error'> & { period: Period };
