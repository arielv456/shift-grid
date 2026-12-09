// The per-period report from what the admin's period layout already reads, plus the period's done
// swaps. Members who left are found on the shifts they held; their name is the one stored there.
import {
  periodReport,
  type PeriodReport,
  type ReportMember,
  type ShiftDoc,
  type SwapDoc,
} from '@shift-grid/rules';
import type { Item } from '../../data/useFirestore.ts';
import type { AdminPeriodData } from '../overview/useAdminPeriod.ts';

export type ReportView = {
  report: PeriodReport;
  /** Display names by member ID: active members first, then the names stored on the shifts. */
  names: Map<string, string>;
  /** Shifts by ID, for the empty-shift lines. */
  shifts: Map<string, ShiftDoc>;
};

type ReportData = Pick<AdminPeriodData, 'period' | 'shifts' | 'members' | 'overrides'>;

/** Active members first, then the names stored on the shifts (members who have left). */
function namesOf(data: ReportData): Map<string, string> {
  const names = new Map<string, string>();
  for (const shift of data.shifts) {
    for (const item of shift.data.assignments) names.set(item.memberId, item.displayName);
  }
  for (const member of data.members) names.set(member.id, member.data.displayName);
  return names;
}

/** The active members, then those who have left (names on the shifts only), each with its override. */
function reportMembers(data: ReportData, names: Map<string, string>): ReportMember[] {
  const activeIds = new Set(data.members.map((member) => member.id));
  const leftIds = [...names.keys()].filter((memberId) => !activeIds.has(memberId)).sort();
  const memberOf = (id: string, hasLeft: boolean): ReportMember => ({
    id,
    override: data.overrides.get(id) ?? null,
    hasLeft,
  });
  return [
    ...data.members.map((member) => memberOf(member.id, false)),
    ...leftIds.map((memberId) => memberOf(memberId, true)),
  ];
}

const swapOf = ({ data: swap }: Item<SwapDoc>) => ({
  type: swap.type,
  fromMemberId: swap.from.memberId,
  toMemberId: swap.type === 'exchange' ? (swap.to?.memberId ?? null) : swap.takenBy,
});

export function reportView(data: ReportData, doneSwaps: Item<SwapDoc>[]): ReportView {
  const names = namesOf(data);
  const report = periodReport({
    rules: data.period.rules,
    shifts: data.shifts.map((item) => ({ id: item.id, ...item.data })),
    members: reportMembers(data, names),
    doneSwaps: doneSwaps.map(swapOf),
  });
  const shifts = new Map(data.shifts.map((item) => [item.id, item.data]));
  return { report, names, shifts };
}
