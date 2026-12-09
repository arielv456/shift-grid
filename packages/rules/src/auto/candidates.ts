// Auto-assign: who may take which free place. A pair (shift, member) is a candidate when the member
// could take the shift alone on top of what they hold now — the check as a draft (3–6, 8, 9, 11–13 hard,
// RESERVE left to the model, which sees the member's whole set) — and hasn't marked it "can't".
import { checkAssignment, type CheckInput, type CheckResult, type Picking } from '../check.ts';
import { byId } from '../collections.ts';
import { effectiveRules } from '../limits.ts';
import type { PREFERENCE_MARKS } from '../schema/auto.ts';
import type { Instant } from '../time/zone.ts';
import {
  own,
  type HeldShift,
  type Member,
  type Override,
  type RuleSet,
  type Shift,
  type ShiftTime,
} from '../types.ts';

export type Preference = (typeof PREFERENCE_MARKS)[number];

export type AutoMember = Member & {
  override: Override | null;
  /** The member's shifts in this period now. */
  held: HeldShift[];
  /** Their shifts in the previous and next period. */
  adjacent: ShiftTime[];
};

export type AutoInput = {
  rules: RuleSet;
  /** `all`: every free place; `empty`: only shifts nobody holds yet. Neither removes an assignment. */
  scope: 'all' | 'empty';
  /** Every shift of the period. */
  shifts: Shift[];
  /** The org's active members, no-login members included. */
  members: AutoMember[];
  /** memberId → shiftId → mark; no mark is "can". */
  preferences: Record<string, Record<string, Preference>>;
  /** Shifts that have started are never filled. */
  now: Instant;
};

/** A drafted place: shift and member as positions in the sorted lists the model was built from. */
export type Pair = { shift: number; member: number; isPreferred: boolean };

export type Candidates = {
  /** Shifts with free places in scope, sorted by ID. */
  shifts: Shift[];
  /** Members with at least one candidate pair, sorted by ID. */
  members: AutoMember[];
  pairs: Pair[];
};

/** A draft check never looks at the picking window (actor `draft`). */
export const DRAFT_PICKING: Picking = { open: false, reason: 'closed', at: null };

export const freePlaces = (shift: Shift): number =>
  Math.max(0, shift.headcount - shift.assignedMemberIds.length);

function inScope(shift: Shift, input: AutoInput): boolean {
  if (shift.startsAt <= input.now || freePlaces(shift) === 0) return false;
  return input.scope === 'all' || shift.assignedMemberIds.length === 0;
}

/** The shifts a draft may fill: not started, with a free place, in scope; sorted by ID. */
export function shiftsInScope(input: AutoInput): Shift[] {
  return input.shifts.filter((shift) => inScope(shift, input)).sort(byId);
}

/** The member's mark on a shift; IDs are any string, so nothing inherited is ever read as a mark. */
export function markOf(input: AutoInput, memberId: string, shiftId: string): Preference {
  const marks = own(input.preferences, memberId);
  return (marks ? own(marks, shiftId) : undefined) ?? 'can';
}

/** A draft checks one org's period, outside any picking window. */
const AS_DRAFT: Pick<CheckInput, 'otherOrgs' | 'actor' | 'picking'> = {
  otherOrgs: [],
  actor: 'draft',
  picking: DRAFT_PICKING,
};

/** The check as a draft makes it: the member taking `shift` on top of `held`. */
export function draftCheck(
  input: AutoInput,
  member: AutoMember,
  shift: Shift,
  held: HeldShift[],
): CheckResult {
  const { rules, now } = input;
  const { override, adjacent } = member;
  return checkAssignment({ ...AS_DRAFT, rules, override, shift, member, held, adjacent, now });
}

type MemberPair = { index: number; isPreferred: boolean };

function pairsOfMember(input: AutoInput, member: AutoMember, shifts: Shift[]): MemberPair[] {
  return shifts.flatMap((shift, index) => {
    const mark = markOf(input, member.id, shift.id);
    const canTake = mark !== 'cannot' && draftCheck(input, member, shift, member.held).ok;
    return canTake ? [{ index, isPreferred: mark === 'prefer' }] : [];
  });
}

/** Sorted by ID throughout, so the same input always gives the same model (determinism). */
export function findCandidates(input: AutoInput): Candidates {
  const shifts = shiftsInScope(input);
  const found = [...input.members]
    .filter((member) => effectiveRules(input.rules, member.override).total.max !== 0)
    .sort(byId)
    .map((member) => ({ member, mine: pairsOfMember(input, member, shifts) }))
    .filter(({ mine }) => mine.length > 0);
  const pairs = found.flatMap(({ mine }, member) =>
    mine.map(({ index, isPreferred }) => ({ shift: index, member, isPreferred })),
  );
  return { shifts, members: found.map(({ member }) => member), pairs };
}
