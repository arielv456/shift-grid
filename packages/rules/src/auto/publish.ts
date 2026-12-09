// Publishing a draft for one member: which drafted places still fit the current state. The
// member's whole set is judged together (actor `draft`), never one drafted place at a time, so a
// set that is valid as a whole is never refused halfway. Drafted places count as made after everything
// the member already holds, so a clash is always pinned on a drafted place; what the member already holds
// is never judged here (an admin settles that through).
import { byId } from '../collections.ts';
import { effectiveRules } from '../limits.ts';
import type { AutoInput, AutoMember } from './candidates.ts';
import { summarizeDraft, type Draft, type Placement } from './draft.ts';
import type { Instant } from '../time/zone.ts';
import type { Member, Override, RuleSet, Shift, ShiftTime } from '../types.ts';
import {
  memberSetViolations,
  type Entry,
  type PeriodShift,
  type Violation,
  type ViolationCode,
} from '../violations.ts';

export type SkipCode = ViolationCode | 'SHIFT_STARTED' | 'ALREADY_MINE' | 'FULL';
export type Skipped = { shiftId: string; code: SkipCode; ruleId?: string };
export type Published = { kept: Shift[]; skipped: Skipped[] };

export type PublishInput = {
  rules: RuleSet;
  override: Override | null;
  member: Member;
  /** What the member holds in the period now. */
  held: ShiftTime[];
  /** The member's drafted places, each shift as stored now (its people and headcount). */
  drafted: Shift[];
  adjacent: ShiftTime[];
  now: Instant;
};

const asPeriodShift = (shift: ShiftTime, extra: Partial<PeriodShift> = {}): PeriodShift => ({
  ...shift,
  headcount: 1,
  requiredQualificationIds: [],
  assignments: [],
  ...extra,
});

const entry = (shift: PeriodShift, id: string, memberId: string, at: number): Entry => ({
  shift,
  assignment: { id, memberId, at, hasException: false, overridden: [] },
});

/** Why a drafted place cannot be published whatever the rules say, or null. */
function statusSkip(shift: Shift, input: PublishInput): SkipCode | null {
  if (shift.startsAt <= input.now) return 'SHIFT_STARTED';
  if (shift.assignedMemberIds.includes(input.member.id)) return 'ALREADY_MINE';
  return shift.assignedMemberIds.length >= shift.headcount ? 'FULL' : null;
}

function splitByStatus(input: PublishInput): Published {
  const skipped: Skipped[] = [];
  const kept = [...input.drafted].sort(byId).filter((shift) => {
    const code = statusSkip(shift, input);
    if (code) skipped.push({ shiftId: shift.id, code });
    return code === null;
  });
  return { kept, skipped };
}

/** Held places count as made before any drafted one: only their order against drafted places matters. */
const heldEntries = (input: PublishInput): Entry[] =>
  input.held.map((shift, index) =>
    entry(asPeriodShift(shift), `held-${String(index)}`, input.member.id, index),
  );

const draftedEntries = (input: PublishInput, kept: Shift[]): Entry[] =>
  kept.map((shift, index) => {
    const { headcount, requiredQualificationIds } = shift;
    const periodShift = asPeriodShift(shift, { headcount, requiredQualificationIds });
    return entry(periodShift, `draft-${shift.id}`, input.member.id, input.held.length + index);
  });

const skippedOf = ({ shiftId, code, ruleId }: Violation): Skipped =>
  ruleId === undefined ? { shiftId, code } : { shiftId, code, ruleId };

type SetScope = { input: PublishInput; rules: RuleSet; held: Entry[] };

/** Each drafted shift's first violation in the member's whole set, by shift ID. */
function firstViolations({ input, rules, held }: SetScope, kept: Shift[]): Map<string, Skipped> {
  const entries = [...held, ...draftedEntries(input, kept)];
  const found = memberSetViolations(entries, input.member, rules, input.adjacent, input.now);
  const first = new Map<string, Skipped>();
  for (const violation of found) {
    const isDrafted = violation.assignmentId.startsWith('draft-');
    if (isDrafted && !first.has(violation.shiftId))
      first.set(violation.shiftId, skippedOf(violation));
  }
  return first;
}

/** The drafted places the member may get now, and each one left out with the rule that stopped it. */
export function draftToPublish(input: PublishInput): Published {
  const open = splitByStatus(input);
  const rules = effectiveRules(input.rules, input.override);
  const scope: SetScope = { input, rules, held: heldEntries(input) };
  const { skipped } = open;
  let { kept } = open;
  for (;;) {
    const first = firstViolations(scope, kept);
    if (first.size === 0) return { kept, skipped };
    skipped.push(...first.values());
    kept = kept.filter((shift) => !first.has(shift.id));
  }
}

function keptForMember(
  input: AutoInput,
  assignments: Placement[],
  member: AutoMember,
  shiftsById: ReadonlyMap<string, Shift>,
): Placement[] {
  const drafted = assignments.flatMap((item) =>
    item.memberId === member.id ? (shiftsById.get(item.shiftId) ?? []) : [],
  );
  if (drafted.length === 0) return [];
  const { override, held, adjacent } = member;
  const { rules, now } = input;
  const result = draftToPublish({ rules, override, member, held, drafted, adjacent, now });
  return result.kept.map((shift) => ({ shiftId: shift.id, memberId: member.id }));
}

/**
 * "a draft that the server validates before saving": each member's drafted set is judged whole, the
 * way publishing judges it, and a place that breaks a rule goes back to the empty places, where the report
 * names the rule. A guard against a modelling slip or a solver tolerance, not a second solve.
 */
export function validateDraft(input: AutoInput, draft: Draft): Draft {
  const shiftsById = new Map(input.shifts.map((shift) => [shift.id, shift]));
  const kept = input.members.flatMap((member) =>
    keptForMember(input, draft.assignments, member, shiftsById),
  );
  if (kept.length === draft.assignments.length) return draft;
  return summarizeDraft(input, kept, { isOptimal: draft.isOptimal, removed: [] });
}
