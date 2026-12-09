// What the overview shows, worked out from the period data. Pure, so it is tested without
// Firestore: staffed and empty shifts, who hasn't completed (members with no state document included),
// the members who could fill a gap, and the kept exceptions that still stand.
import {
  addDays,
  dayOfWeek,
  effectiveRules,
  engineMember,
  heldOf,
  memberStatus,
  rankCandidates,
  type FeasibilityDoc,
  type Instant,
  type LocalDate,
  type Ranking,
  type ShiftDoc,
} from '@shift-grid/rules';
import { shiftFor } from '../../data/engine.ts';
import type { Item } from '../../data/useFirestore.ts';
import type { AdminPeriodData } from './useAdminPeriod.ts';

const WEEK_DAYS = 7;

export const isOpen = (shift: ShiftDoc): boolean =>
  shift.assignedMemberIds.length < shift.headcount;

/** Shifts with every place taken, out of all of them, and the ones with a place left. */
export function staffing(shifts: Item<ShiftDoc>[]): {
  staffed: number;
  total: number;
  open: Item<ShiftDoc>[];
} {
  const open = shifts.filter((item) => isOpen(item.data));
  return { staffed: shifts.length - open.length, total: shifts.length, open };
}

/** The time category with the most open shifts ("of them, 5 nights"), or null when none is open. */
export function mostOpenCategory(
  open: Item<ShiftDoc>[],
): { categoryId: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const { data } of open) {
    if (data.timeCategoryId === null) continue;
    counts.set(data.timeCategoryId, (counts.get(data.timeCategoryId) ?? 0) + 1);
  }
  let best: { categoryId: string; count: number } | null = null;
  for (const [categoryId, count] of counts) {
    if (best === null || count > best.count) best = { categoryId, count };
  }
  return best;
}

export type Pending = {
  memberId: string;
  name: string;
  /** Held shifts so far. */
  count: number;
  missing: { ruleId: string; deficit: number }[];
  /** False = a no-login member: can't pick or get a reminder; only the admins assign them. */
  hasAccount: boolean;
};

/** Active members who haven't met every minimum, by name. Admins only. */
export function notCompleted(data: AdminPeriodData): Pending[] {
  return data.members.flatMap((member) => {
    const progress = progressOf(data, member.id);
    if (progress.complete) return [];
    const { count, missing } = progress;
    const hasAccount = member.data.uid !== null;
    return [{ memberId: member.id, name: member.data.displayName, count, missing, hasAccount }];
  });
}

/** Those of `pending` a reminder can reach: a no-login member has no account to notify. */
export const remindable = (pending: Pending[]): Pending[] =>
  pending.filter((item) => item.hasAccount);

/** Where a member stands on their minimums, and how many shifts they hold. */
function progressOf(data: AdminPeriodData, memberId: string) {
  const state = data.states.get(memberId);
  if (state) return { complete: state.complete, count: state.items.length, missing: state.missing };
  // No state document: the member holds nothing yet, which is incomplete if any minimum is set.
  const effective = effectiveRules(data.period.rules, data.overrides.get(memberId) ?? null);
  const status = memberStatus(effective, []);
  return { complete: status.complete, count: 0, missing: status.missing };
}

/** Every active member, sorted into eligible and not eligible for this shift. */
export function candidatesFor(data: AdminPeriodData, item: Item<ShiftDoc>, now: Instant): Ranking {
  return rankCandidates({
    rules: data.period.rules,
    shift: shiftFor(item, data.posts),
    candidates: data.members.map((member) => candidateOf(data, member.id)),
    now,
  });
}

function candidateOf(data: AdminPeriodData, memberId: string) {
  return {
    member: engineMember(memberId, data.secrets.get(memberId)),
    override: data.overrides.get(memberId) ?? null,
    held: heldOf(data.states.get(memberId)?.items ?? []),
    adjacent: data.adjacent.get(memberId) ?? [],
  };
}

export type KeptException = {
  shift: Item<ShiftDoc>;
  assignmentId: string;
  memberId: string;
  name: string;
  overriddenRules: { code: string; ruleId?: string | undefined }[];
};

/**
 * The kept exceptions whose assignment is still on its shift: the list is derived when the period is
 * re-checked, so one cancelled since is dropped here.
 */
export function keptExceptions(data: AdminPeriodData): KeptException[] {
  return (data.violations?.exceptions ?? []).flatMap((entry) => {
    const shift = data.shifts.find((item) => item.id === entry.shiftId);
    const assignment = shift?.data.assignments.find((item) => item.id === entry.assignmentId);
    if (!shift || !assignment) return [];
    const kept: KeptException = {
      shift,
      assignmentId: entry.assignmentId,
      memberId: assignment.memberId,
      name: assignment.displayName,
      overriddenRules: entry.overriddenRules,
    };
    return [kept];
  });
}

type Issue = FeasibilityDoc['issues'][number];

/**
 * The feasibility issue the period page tells in words: the first error, else "will stay empty",
 * with how many others there are. Null when only lesser warnings are left: those stay a count.
 */
export function headlineIssue(issues: Issue[]): { issue: Issue; more: number } | null {
  const issue =
    issues.find((item) => item.severity === 'error') ??
    issues.find((item) => item.code === 'WILL_STAY_EMPTY');
  return issue ? { issue, more: issues.length - 1 } : null;
}

/** The Sundays that start each week the period touches (week by week, the week starts Sunday). */
export function weekStarts(startDate: LocalDate, endDate: LocalDate): LocalDate[] {
  const first = addDays(startDate, -dayOfWeek(startDate));
  const weeks: LocalDate[] = [];
  for (let week = first; week <= endDate; week = addDays(week, WEEK_DAYS)) weeks.push(week);
  return weeks;
}

/** The week to open: the one with today in it, else the period's first week. */
export function weekOf(weeks: LocalDate[], today: LocalDate): LocalDate | undefined {
  return weeks.findLast((week) => week <= today) ?? weeks[0];
}
