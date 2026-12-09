// Reading the solver's answer into a draft: the drafted places, why each place left empty stayed empty,
// and what each member still misses afterwards. Pure: the function runs HiGHS and passes its values in.
import type { Failure } from '../check.ts';
import { byId, compareText, groupBy } from '../collections.ts';
import { effectiveRules, memberStatus, type MemberStatus } from '../limits.ts';
import type { HeldShift, Shift } from '../types.ts';
import {
  draftCheck,
  freePlaces,
  markOf,
  shiftsInScope,
  type AutoInput,
  type AutoMember,
} from './candidates.ts';
import type { AutoModel } from './model.ts';

/** What the solver returned: `timeLimit` is the best draft found in the time allowed, not proven best. */
export type SolverOutput = { status: 'optimal' | 'timeLimit'; values: Record<string, number> };

/**
 * Why one member did not get an empty place: the first rule against the member's drafted set, `CANNOT`
 * when only their own "can't" mark stood in the way, `NOT_REACHED` when nothing did. Only a draft cut short
 * by the time limit has those: in an optimal one, one more place always lowers the objective. `REMOVED` when
 * the admin took that member out of this place in the draft.
 */
export type UnassignedCode = Failure['code'] | 'CANNOT' | 'NOT_REACHED' | 'REMOVED';

/** A drafted place by IDs, as a draft stores it. */
export type Placement = { shiftId: string; memberId: string };

export type Unassigned = {
  shiftId: string;
  /** Places still empty after the draft. */
  places: number;
  /** How many members each reason kept out, most first, then by code. */
  reasons: { code: UnassignedCode; count: number }[];
};

export type Draft = {
  isOptimal: boolean;
  /** Sorted by shift, then member. */
  assignments: Placement[];
  unassigned: Unassigned[];
  /** Members with a minimum still unmet after the draft, sorted by ID. */
  incomplete: { memberId: string; missing: MemberStatus['missing'] }[];
};

/** A value counts as chosen above one half: solvers return binaries as floats near 0 or 1. */
const CHOSEN = 0.5;

type Drafted = { shift: Shift; member: AutoMember };

/** What the report needs about the draft as a whole. */
type ReportScope = {
  input: AutoInput;
  /** Sorted by ID. */
  members: AutoMember[];
  heldAfter: (member: AutoMember) => HeldShift[];
  removed: ReadonlySet<string>;
};

function draftedPairs(model: AutoModel, output: SolverOutput): Placement[] {
  const { candidates } = model;
  return candidates.pairs.flatMap((pair, k) => {
    const shift = candidates.shifts[pair.shift];
    const member = candidates.members[pair.member];
    return shift && member && (output.values[`x${String(k)}`] ?? 0) > CHOSEN
      ? [{ shiftId: shift.id, memberId: member.id }]
      : [];
  });
}

const placementKey = ({ shiftId, memberId }: Placement): string => `${shiftId}\n${memberId}`;

const placementOf = ({ shift, member }: Drafted): Placement => ({
  shiftId: shift.id,
  memberId: member.id,
});

const byPlacement = (a: Placement, b: Placement): number =>
  compareText(a.shiftId, b.shiftId) || compareText(a.memberId, b.memberId);

function reasonFor(scope: ReportScope, member: AutoMember, shift: Shift): UnassignedCode {
  if (scope.removed.has(placementKey({ shiftId: shift.id, memberId: member.id }))) return 'REMOVED';
  const result = draftCheck(scope.input, member, shift, scope.heldAfter(member));
  if (!result.ok) return result.code;
  return markOf(scope.input, member.id, shift.id) === 'cannot' ? 'CANNOT' : 'NOT_REACHED';
}

function countReasons(codes: UnassignedCode[]): Unassigned['reasons'] {
  const counts = new Map<UnassignedCode, number>();
  for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  return [...counts.entries()]
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => b.count - a.count || compareText(a.code, b.code));
}

function resolvePlacements(input: AutoInput, placements: readonly Placement[]): Drafted[] {
  const shiftsById = new Map(input.shifts.map((shift) => [shift.id, shift]));
  const membersById = new Map(input.members.map((member) => [member.id, member]));
  return placements.flatMap(({ shiftId, memberId }) => {
    const shift = shiftsById.get(shiftId);
    const member = membersById.get(memberId);
    return shift && member ? [{ shift, member }] : [];
  });
}

function heldAfterDraft(drafted: Drafted[]): ReportScope['heldAfter'] {
  const draftedBy = groupBy(
    drafted,
    ({ member }) => member.id,
    ({ shift }): HeldShift => ({ ...shift, stageId: null }),
  );
  return (member) => [...member.held, ...(draftedBy.get(member.id) ?? [])];
}

function unassignedPlaces(scope: ReportScope, drafted: Drafted[]): Unassigned[] {
  const takenIn = groupBy(
    drafted,
    ({ shift }) => shift.id,
    ({ member }) => member.id,
  );
  return shiftsInScope(scope.input).flatMap((original) => {
    const taken = takenIn.get(original.id) ?? [];
    const shift = { ...original, assignedMemberIds: [...original.assignedMemberIds, ...taken] };
    const places = freePlaces(shift);
    if (places === 0) return [];
    const codes = scope.members.map((member) => reasonFor(scope, member, shift));
    return [{ shiftId: shift.id, places, reasons: countReasons(codes) }];
  });
}

function incompleteMembers({ input, members, heldAfter }: ReportScope): Draft['incomplete'] {
  return members.flatMap((member) => {
    const status = memberStatus(effectiveRules(input.rules, member.override), heldAfter(member));
    return status.complete ? [] : [{ memberId: member.id, missing: status.missing }];
  });
}

const reportScope = (
  input: AutoInput,
  drafted: Drafted[],
  removed: readonly Placement[],
): ReportScope => ({
  input,
  members: [...input.members].sort(byId),
  heldAfter: heldAfterDraft(drafted),
  removed: new Set(removed.map(placementKey)),
});

/** Output. Members and shifts come from the input, so ones the model left out are explained too. */
export function readDraft(input: AutoInput, model: AutoModel, output: SolverOutput): Draft {
  return summarizeDraft(input, draftedPairs(model, output), {
    isOptimal: output.status === 'optimal',
    removed: [],
  });
}

/**
 * A draft's report for a set of drafted places, as the period stands in `input`: the empty places with
 * their reasons and the members still incomplete. Used for the solver's answer and again after the admin
 * removes a place from the draft. A place whose shift or member is gone is left out.
 */
export function summarizeDraft(
  input: AutoInput,
  placements: readonly Placement[],
  options: { isOptimal: boolean; removed: readonly Placement[] },
): Draft {
  const drafted = resolvePlacements(input, placements);
  const scope = reportScope(input, drafted, options.removed);
  return {
    isOptimal: options.isOptimal,
    assignments: drafted.map(placementOf).sort(byPlacement),
    unassigned: unassignedPlaces(scope, drafted),
    incomplete: incompleteMembers(scope),
  };
}
