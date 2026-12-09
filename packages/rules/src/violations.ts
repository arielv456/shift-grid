// After an admin changes rules, a shift's time or the calendar, which existing assignments no longer
// fit? The same whole-set check validates an auto-assign draft: a member's assignments are judged
// together, in the order they were made, so the later assignment of a clashing pair is the one reported.
import { groupBy } from './collections.ts';
import { effectiveRules } from './limits.ts';
import { daysBetween, hoursBetween, type Instant } from './time/zone.ts';
import { matches, own, type Member, type Override, type RuleSet, type ShiftTime } from './types.ts';

export type ViolationCode =
  'NOT_QUALIFIED' | 'RESTRICTED' | 'TOTAL_MAX' | 'QUOTA_MAX' | 'OVERLAP' | 'REST' | 'CONSECUTIVE';

export type Violation = {
  shiftId: string;
  assignmentId: string;
  memberId: string;
  code: ViolationCode;
  ruleId?: string;
};

/** `RESERVE` can be confirmed by an admin too, though it is never a violation of a finished set. */
export type Overridden = { code: ViolationCode | 'RESERVE'; ruleId?: string };

export type PlacedAssignment = {
  id: string;
  memberId: string;
  /** When the assignment was made. */
  at: Instant;
  /** Kept by an admin as a one-time exception: counted, but never reported again. */
  hasException: boolean;
  /**
   * Rules an admin knowingly bent when assigning: counted, but not reported again. A quota or
   * no-consecutive rule is matched by its ID; the other codes are matched by code alone.
   */
  overridden: Overridden[];
};

export type PeriodShift = ShiftTime & {
  headcount: number;
  requiredQualificationIds: string[];
  assignments: PlacedAssignment[];
};

export type ViolationsInput = {
  rules: RuleSet;
  /** Every member who holds an assignment. One missing here is checked on counts and times only. */
  members: Record<string, Member>;
  overrides: Record<string, Override>;
  shifts: PeriodShift[];
  /** Per member: their shifts in the previous and next period. */
  adjacent: Record<string, ShiftTime[]>;
  /** Shifts that have already started are history: they count, but are not offered for cancelling. */
  now: Instant;
};

export type Entry = { shift: PeriodShift; assignment: PlacedAssignment };
type Broken = { code: ViolationCode; ruleId?: string };

const overlaps = (a: ShiftTime, b: ShiftTime): boolean =>
  a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/** An overlap makes rest meaningless; otherwise the gap between them must reach `restHours`. */
function timeBreak(a: ShiftTime, b: ShiftTime, rules: RuleSet): Broken[] {
  if (overlaps(a, b)) return [{ code: 'OVERLAP' }];
  const [first, second] = a.startsAt <= b.startsAt ? [a, b] : [b, a];
  return hoursBetween(first.endsAt, second.startsAt) < rules.restHours ? [{ code: 'REST' }] : [];
}

function consecutiveBreak(a: ShiftTime, b: ShiftTime, rules: RuleSet): Broken[] {
  const rule = rules.noConsecutive.find(
    (r) =>
      matches(r.selector, a.categoryIds) &&
      matches(r.selector, b.categoryIds) &&
      Math.abs(daysBetween(a.date, b.date)) === 1,
  );
  return rule ? [{ code: 'CONSECUTIVE', ruleId: rule.id }] : [];
}

/** Every time rule two shifts of one member break together. */
const clashes = (a: ShiftTime, b: ShiftTime, rules: RuleSet): Broken[] => [
  ...timeBreak(a, b, rules),
  ...consecutiveBreak(a, b, rules),
];

const violation = (entry: Entry, broken: Broken): Violation => ({
  shiftId: entry.shift.id,
  assignmentId: entry.assignment.id,
  memberId: entry.assignment.memberId,
  ...broken,
});

function personViolations(entries: Entry[], member: Member | undefined): Violation[] {
  if (!member) return [];
  return entries.flatMap((entry) => {
    const { shift } = entry;
    const isUnqualified = shift.requiredQualificationIds.some(
      (id) => !member.qualificationIds.includes(id),
    );
    const isRestricted = shift.categoryIds.some((id) => member.restrictedCategoryIds.includes(id));
    return [
      ...(isUnqualified ? [violation(entry, { code: 'NOT_QUALIFIED' })] : []),
      ...(isRestricted ? [violation(entry, { code: 'RESTRICTED' })] : []),
    ];
  });
}

/** The entries past each maximum, in judging order, break it. */
function countViolations(entries: Entry[], rules: RuleSet): Violation[] {
  const overTotal = rules.total.max === null ? [] : entries.slice(rules.total.max);
  return [
    ...overTotal.map((entry) => violation(entry, { code: 'TOTAL_MAX' })),
    ...rules.quotas.flatMap((quota) => {
      if (quota.max === null) return [];
      const matching = entries.filter((entry) => matches(quota.selector, entry.shift.categoryIds));
      return matching
        .slice(quota.max)
        .map((entry) => violation(entry, { code: 'QUOTA_MAX', ruleId: quota.id }));
    }),
  ];
}

function timeClashes(entries: Entry[], adjacent: ShiftTime[], rules: RuleSet): Violation[] {
  return entries.flatMap((entry, index) => {
    const earlier: ShiftTime[] = [...entries.slice(0, index).map((e) => e.shift), ...adjacent];
    return earlier.flatMap((other) =>
      clashes(entry.shift, other, rules).map((broken) => violation(entry, broken)),
    );
  });
}

/**
 * Every rule one member's set of assignments breaks. `entries` in any order. Shifts that have started are
 * history and are judged first, so a clash is pinned on an assignment that can still be cancelled; the
 * rest are judged in the order the assignments were made. Used after changes to a published period and to validate a draft's result
 * per member.
 */
export function memberSetViolations(
  entries: Entry[],
  member: Member | undefined,
  rules: RuleSet,
  adjacent: ShiftTime[],
  now: Instant,
): Violation[] {
  const ordered = judgingOrder(entries, now);
  return distinct([
    ...personViolations(ordered, member),
    ...countViolations(ordered, rules),
    ...timeClashes(ordered, adjacent, rules),
  ]);
}

/** Started shifts first, then in the order the assignments were made. */
function judgingOrder(entries: Entry[], now: Instant): Entry[] {
  const hasStarted = (entry: Entry): number => (entry.shift.startsAt <= now ? 0 : 1);
  return [...entries].sort(
    (a, b) =>
      hasStarted(a) - hasStarted(b) ||
      a.assignment.at - b.assignment.at ||
      a.shift.id.localeCompare(b.shift.id),
  );
}

/** One violation per assignment, code and rule: the first one found. */
function distinct(violations: Violation[]): Violation[] {
  const seen = new Set<string>();
  return violations.filter((item) => {
    const key = `${item.assignmentId}|${item.code}|${item.ruleId ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type ViolationsResult = {
  violations: Violation[];
  /** Shifts not yet started with more people than places: the admin chooses whom to remove. */
  overHeadcount: {
    shiftId: string;
    assigned: number;
    headcount: number;
    assignmentIds: string[];
  }[];
};

/** Not offered again: kept exceptions, rules an admin already confirmed, and shifts that have started. */
function isSettled(entry: Entry | undefined, item: Violation, now: Instant): boolean {
  if (!entry) return true;
  const { assignment, shift } = entry;
  return (
    assignment.hasException ||
    assignment.overridden.some(
      (rule) =>
        rule.code === item.code && (rule.ruleId === undefined || rule.ruleId === item.ruleId),
    ) ||
    shift.startsAt <= now
  );
}

function memberViolations(input: ViolationsInput, memberId: string, entries: Entry[]): Violation[] {
  const rules = effectiveRules(input.rules, own(input.overrides, memberId) ?? null);
  const member = own(input.members, memberId);
  const adjacent = own(input.adjacent, memberId) ?? [];
  const byId = new Map(entries.map((entry) => [entry.assignment.id, entry]));
  return memberSetViolations(entries, member, rules, adjacent, input.now).filter(
    (item) => !isSettled(byId.get(item.assignmentId), item, input.now),
  );
}

function overHeadcount({ shifts, now }: ViolationsInput): ViolationsResult['overHeadcount'] {
  return shifts
    .filter((shift) => shift.assignments.length > shift.headcount && shift.startsAt > now)
    .map((shift) => ({
      shiftId: shift.id,
      assigned: shift.assignments.length,
      headcount: shift.headcount,
      assignmentIds: shift.assignments.map((assignment) => assignment.id),
    }));
}

/** Every assignment of a published period that no longer fits its rules, times or headcount. */
export function findViolations(input: ViolationsInput): ViolationsResult {
  const placed = input.shifts.flatMap((shift) =>
    shift.assignments.map((assignment): Entry => ({ shift, assignment })),
  );
  const byMember = groupBy(
    placed,
    (entry) => entry.assignment.memberId,
    (entry) => entry,
  );
  const violations = [...byMember.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([memberId, entries]) => memberViolations(input, memberId, entries));
  return { violations, overHeadcount: overHeadcount(input) };
}
