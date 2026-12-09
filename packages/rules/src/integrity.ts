// Integrity rule: every member state is derivable from the shifts. The dispatcher's nightly run
// rebuilds each state from the shifts and reports every difference; it never repairs on its own.
import { groupBy } from './collections.ts';
import { effectiveRules, memberStatus } from './limits.ts';
import type { MemberStateDoc, ShiftDoc } from './schema/period.ts';
import type { Override, RuleSet } from './types.ts';

export type IntegrityProblemCode =
  /** The shifts give the member assignments but the member has no state document. */
  | 'STATE_MISSING'
  /** An assignment on a shift that the member's state does not list. */
  | 'ITEM_MISSING'
  /** A state item whose assignment is on no shift of the period. */
  | 'ITEM_EXTRA'
  /** A state item whose shift, time, categories, stage, round or source differ from the shift's. */
  | 'ITEM_STALE'
  /** `complete` or `missing` differ from what the shifts and the rules give. */
  | 'COMPLETION_STALE';

export type IntegrityProblem = {
  memberId: string;
  code: IntegrityProblemCode;
  assignmentId: string | null;
};

export type IntegrityInput = {
  rules: RuleSet;
  /** Every shift of the period, with its document ID. */
  shifts: ({ id: string } & Pick<
    ShiftDoc,
    'startsAt' | 'endsAt' | 'date' | 'categoryIds' | 'assignments'
  >)[];
  /** Each member state of the period by member ID. */
  states: Map<string, Pick<MemberStateDoc, 'items' | 'complete' | 'missing'>>;
  overrides: Map<string, Override | null>;
};

type Item = MemberStateDoc['items'][number];

function expectedItems(input: IntegrityInput): Map<string, Item[]> {
  const placed = input.shifts.flatMap((shift) =>
    shift.assignments.map((assignment) => ({ shift, assignment })),
  );
  return groupBy(placed, ({ assignment }) => assignment.memberId, itemOf);
}

type Placed = {
  shift: IntegrityInput['shifts'][number];
  assignment: IntegrityInput['shifts'][number]['assignments'][number];
};

const itemOf = ({ shift, assignment }: Placed): Item => ({
  assignmentId: assignment.id,
  shiftId: shift.id,
  startsAt: shift.startsAt,
  endsAt: shift.endsAt,
  date: shift.date,
  categoryIds: shift.categoryIds,
  stageId: assignment.stageId,
  round: assignment.round,
  source: assignment.source,
});

const sameSet = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((value) => b.includes(value));

function isSameItem(stored: Item, expected: Item): boolean {
  return (
    stored.shiftId === expected.shiftId &&
    stored.startsAt === expected.startsAt &&
    stored.endsAt === expected.endsAt &&
    stored.date === expected.date &&
    sameSet(stored.categoryIds, expected.categoryIds) &&
    stored.stageId === expected.stageId &&
    stored.round === expected.round &&
    stored.source === expected.source
  );
}

function isSameMissing(
  stored: { ruleId: string; deficit: number }[],
  expected: { ruleId: string; deficit: number }[],
): boolean {
  return (
    stored.length === expected.length &&
    stored.every(
      (item, index) =>
        item.ruleId === expected[index]?.ruleId && item.deficit === expected[index].deficit,
    )
  );
}

type State = Pick<MemberStateDoc, 'items' | 'complete' | 'missing'>;
type ItemCode = IntegrityProblem['code'];

/** Items the shifts give that the state lacks or holds out of date, then items it holds for nothing. */
const itemProblem = (memberId: string, code: ItemCode, assignmentId: string): IntegrityProblem => ({
  memberId,
  code,
  assignmentId,
});

function itemProblems(memberId: string, want: Item[], items: Item[]): IntegrityProblem[] {
  const problem = (code: ItemCode, assignmentId: string): IntegrityProblem =>
    itemProblem(memberId, code, assignmentId);
  const fromShifts = want.flatMap((item) => {
    const stored = items.find((have) => have.assignmentId === item.assignmentId);
    if (!stored) return [problem('ITEM_MISSING', item.assignmentId)];
    return isSameItem(stored, item) ? [] : [problem('ITEM_STALE', item.assignmentId)];
  });
  const extra = items
    .filter((stored) => !want.some((item) => item.assignmentId === stored.assignmentId))
    .map((stored) => problem('ITEM_EXTRA', stored.assignmentId));
  return [...fromShifts, ...extra];
}

function isCompletionStale(
  input: IntegrityInput,
  memberId: string,
  want: Item[],
  state: State,
): boolean {
  const effective = effectiveRules(input.rules, input.overrides.get(memberId) ?? null);
  const status = memberStatus(effective, want);
  return status.complete !== state.complete || !isSameMissing(state.missing, status.missing);
}

function memberProblems(input: IntegrityInput, memberId: string, want: Item[]): IntegrityProblem[] {
  const state = input.states.get(memberId);
  if (!state) {
    return want.length > 0 ? [{ memberId, code: 'STATE_MISSING', assignmentId: null }] : [];
  }
  const stale = isCompletionStale(input, memberId, want, state);
  return [
    ...itemProblems(memberId, want, state.items),
    ...(stale ? [{ memberId, code: 'COMPLETION_STALE' as const, assignmentId: null }] : []),
  ];
}

/** Every difference between the stored member states and the states the shifts give. */
export function integrityProblems(input: IntegrityInput): IntegrityProblem[] {
  const expected = expectedItems(input);
  const memberIds = [...new Set([...expected.keys(), ...input.states.keys()])].sort();
  return memberIds.flatMap((memberId) =>
    memberProblems(input, memberId, expected.get(memberId) ?? []),
  );
}
