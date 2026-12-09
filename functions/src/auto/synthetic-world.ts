// Tests only. The synthetic load-test instance (invented data): 200 members x 500 shifts over one week, the suggested
// template rules, 2 qualifications, 10% of members restricted from nights, preferences, some existing picks.
import {
  generator,
  instantOf,
  addDays,
  type AutoInput,
  type AutoMember,
  type Preference,
  type RuleSet,
  type Shift,
} from '@shift-grid/rules';

const TZ = 'Asia/Jerusalem';
const KINDS = [
  { kind: 'day', start: '06:00', end: '14:00' },
  { kind: 'evening', start: '14:00', end: '22:00' },
  { kind: 'night', start: '22:00', end: '06:00' },
] as const;

export const RULES: RuleSet = {
  v: 1,
  total: { min: 2, max: 2 },
  quotas: [
    { id: 'q-day', label: 'day', selector: ['day'], min: null, max: 1 },
    { id: 'q-late', label: 'evening or night', selector: ['evening', 'night'], min: 1, max: null },
    { id: 'q-shabbat', label: 'shabbat', selector: ['shabbat'], min: null, max: 1 },
  ],
  restHours: 8,
  noConsecutive: [{ id: 'nc-night', selector: ['night'] }],
};

export type WorldOptions = {
  members: number;
  shifts: number;
  seed: string;
  /** Share of places already taken. */
  existing: number;
};

export function makeWorld(options: WorldOptions): AutoInput {
  const random = generator(options.seed);
  const roll = (): number => random() / 2 ** 32;
  const dates = Array.from({ length: 7 }, (_, i) => addDays(START, i));
  const shifts = makeShifts(dates, options.shifts);
  const members = makeMembers(options.members, roll);
  takeSome(shifts, members, () => roll() < options.existing);
  const preferences = Object.fromEntries(members.map((member) => [member.id, marks(shifts, roll)]));
  const now = instantOf(START, '00:00', TZ) - 86_400_000;
  return { rules: RULES, scope: 'all', shifts, members, preferences, now };
}

const START = '2031-02-02';

/** Each day's kinds, one shift per post, until there are `count`. */
function makeShifts(dates: string[], count: number): Shift[] {
  const posts = Math.ceil(count / (dates.length * KINDS.length));
  const slots = dates.flatMap((date) =>
    KINDS.flatMap((kind) => Array.from({ length: posts }, (_, post) => ({ date, kind, post }))),
  );
  return slots.slice(0, count).map((slot, n) => makeShift(dates, slot, n));
}

type Slot = { date: string; kind: (typeof KINDS)[number]; post: number };

function makeShift(dates: string[], { date, kind, post }: Slot, n: number): Shift {
  const endDate = kind.end <= kind.start ? addDays(date, 1) : date;
  const isShabbat = date === dates[6] || (date === dates[5] && kind.kind !== 'day');
  return {
    id: `s${String(n).padStart(4, '0')}`,
    startsAt: instantOf(date, kind.start, TZ),
    endsAt: instantOf(endDate, kind.end, TZ),
    date,
    categoryIds: isShabbat ? [kind.kind, 'shabbat'] : [kind.kind],
    headcount: 1,
    assignedMemberIds: [],
    requiredQualificationIds: post % 8 === 0 ? ['qual-a'] : post % 8 === 1 ? ['qual-b'] : [],
  };
}

function makeMembers(count: number, roll: () => number): AutoMember[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `m${String(i).padStart(4, '0')}`,
    qualificationIds: [...(roll() < 0.3 ? ['qual-a'] : []), ...(roll() < 0.3 ? ['qual-b'] : [])],
    restrictedCategoryIds: roll() < 0.1 ? ['night'] : [],
    override: null,
    held: [],
    adjacent: [],
  }));
}

/** Some places already taken, each by a member with nothing yet (so the rules hold). */
function takeSome(shifts: Shift[], members: AutoMember[], isTaken: () => boolean): void {
  let next = 0;
  for (const shift of shifts) {
    if (!isTaken() || next >= members.length) continue;
    const member = members[next];
    if (!member || shift.requiredQualificationIds.length > 0) continue;
    if (member.restrictedCategoryIds.some((id) => shift.categoryIds.includes(id))) continue;
    next += 1;
    shift.assignedMemberIds = [member.id];
    member.held.push({ ...shift, stageId: null });
  }
}

/** 15% `prefer`, 10% `cannot`, the rest unmarked. */
function marks(shifts: Shift[], roll: () => number): Record<string, Preference> {
  const byShift: Record<string, Preference> = {};
  for (const shift of shifts) {
    const value = roll();
    if (value < 0.15) byShift[shift.id] = 'prefer';
    else if (value < 0.25) byShift[shift.id] = 'cannot';
  }
  return byShift;
}
