// Reports: per period, each member's count in total and per quota, whether they completed, their done
// exchanges and completed giveaways, and the shifts left empty. A range of periods sums the members up.
import { effectiveRules, memberStatus, type MemberStatus } from './limits.ts';
import type { Override, RuleSet, ShiftTime } from './types.ts';

export type ReportShift = ShiftTime & { headcount: number; assignedMemberIds: string[] };

export type ReportMember = {
  id: string;
  /** The member's override for this period: read per period, so history doesn't change. */
  override: Override | null;
  hasLeft: boolean;
};

/** Only swaps with status `done` count; an exchange has a `to` side, a giveaway a taker. */
export type ReportSwap = {
  type: 'exchange' | 'giveaway';
  fromMemberId: string;
  toMemberId: string | null;
};

export type PeriodReportInput = {
  rules: RuleSet;
  shifts: ReportShift[];
  members: ReportMember[];
  doneSwaps: ReportSwap[];
};

export type MemberReportRow = {
  memberId: string;
  status: MemberStatus;
  /** Done exchanges where the member was either side. */
  exchanges: number;
  /** Completed giveaways the member gave. */
  giveaways: number;
};

export type EmptyShift = { shiftId: string; date: string; missing: number };

export type PeriodReport = { rows: MemberReportRow[]; emptyShifts: EmptyShift[] };

function swapCounts(
  input: PeriodReportInput,
  memberId: string,
): Pick<MemberReportRow, 'exchanges' | 'giveaways'> {
  const isParty = (swap: PeriodReportInput['doneSwaps'][number]): boolean =>
    swap.fromMemberId === memberId || swap.toMemberId === memberId;
  const exchanges = input.doneSwaps.filter((swap) => swap.type === 'exchange' && isParty(swap));
  const giveaways = input.doneSwaps.filter(
    (swap) => swap.type === 'giveaway' && swap.fromMemberId === memberId,
  );
  return { exchanges: exchanges.length, giveaways: giveaways.length };
}

function memberRow(
  input: PeriodReportInput,
  member: ReportMember,
  shifts: ReportShift[],
): MemberReportRow[] {
  const held = shifts.filter((shift) => shift.assignedMemberIds.includes(member.id));
  if (member.hasLeft && held.length === 0) return [];
  const status = memberStatus(effectiveRules(input.rules, member.override), held);
  return [{ memberId: member.id, status, ...swapCounts(input, member.id) }];
}

/** One period. Members who left appear only if they hold a shift in it; rows keep the input order. */
export function periodReport(input: PeriodReportInput): PeriodReport {
  const shiftsByStart = [...input.shifts].sort(
    (a, b) => a.startsAt - b.startsAt || a.id.localeCompare(b.id),
  );
  const rows = input.members.flatMap((member) => memberRow(input, member, shiftsByStart));
  const emptyShifts = shiftsByStart.flatMap((shift) => {
    const missing = shift.headcount - shift.assignedMemberIds.length;
    return missing > 0 ? [{ shiftId: shift.id, date: shift.date, missing }] : [];
  });
  return { rows, emptyShifts };
}

export type RangeRow = {
  memberId: string;
  total: number;
  /** Count per quota ID across the periods; a quota missing from a period adds nothing. */
  byQuota: Record<string, number>;
  periods: number;
  completedPeriods: number;
  exchanges: number;
  giveaways: number;
};

const emptyRangeRow = (memberId: string): RangeRow => ({
  memberId,
  total: 0,
  byQuota: {},
  periods: 0,
  completedPeriods: 0,
  exchanges: 0,
  giveaways: 0,
});

function addPeriod(sum: RangeRow, row: MemberReportRow): void {
  sum.total += row.status.count;
  for (const quota of row.status.byQuota) {
    sum.byQuota[quota.ruleId] = (sum.byQuota[quota.ruleId] ?? 0) + quota.count;
  }
  sum.periods += 1;
  sum.completedPeriods += row.status.complete ? 1 : 0;
  sum.exchanges += row.exchanges;
  sum.giveaways += row.giveaways;
}

/** A range of periods: one summary row per member, in the order members first appear. */
export function rangeReport(reports: PeriodReport[]): RangeRow[] {
  const rows = new Map<string, RangeRow>();
  for (const row of reports.flatMap((report) => report.rows)) {
    const sum = rows.get(row.memberId) ?? emptyRangeRow(row.memberId);
    addPeriod(sum, row);
    rows.set(row.memberId, sum);
  }
  return [...rows.values()];
}
