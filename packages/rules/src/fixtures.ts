// Shared test fixtures: the suggested template of and small builders. Imported by tests only.
import { addDays, instantOf, type Instant, type LocalDate, type LocalTime } from './time/zone.ts';
import { checkAssignment, type CheckInput, type Picking } from './check.ts';
import type { RoundsParams } from './rounds/turns.ts';
import type { HeldShift, Member, RuleSet, Shift } from './types.ts';

export const TZ = 'Asia/Jerusalem';

/** Exactly 2 shifts; at most 1 day; at least 1 evening or night; at most 1 Shabbat/holiday; 8h rest; no two nights in a row. */
export const TEMPLATE: RuleSet = {
  v: 1,
  total: { min: 2, max: 2 },
  quotas: [
    { id: 'q-day', label: 'day', selector: ['day'], min: null, max: 1 },
    {
      id: 'q-evening-night',
      label: 'evening or night',
      selector: ['evening', 'night'],
      min: 1,
      max: null,
    },
    { id: 'q-shabbat', label: 'Shabbat/holiday', selector: ['shabbat'], min: null, max: 1 },
  ],
  restHours: 8,
  noConsecutive: [{ id: 'nc-night', selector: ['night'] }],
};

const HOURS: Record<string, [LocalTime, LocalTime]> = {
  day: ['06:00', '14:00'],
  evening: ['14:00', '22:00'],
  night: ['22:00', '06:00'],
};

let counter = 0;

/** A shift of the template's kinds on a local date; nights end the next morning. */
export function shiftOn(
  date: LocalDate,
  kind: 'day' | 'evening' | 'night',
  extra: Partial<Shift> = {},
): Shift {
  counter += 1;
  const id = `s-${String(counter)}`;
  return { id, ...timesOn(date, kind), date, categoryIds: [kind], ...unassigned(), ...extra };
}

const unassigned = (): Pick<
  Shift,
  'headcount' | 'assignedMemberIds' | 'requiredQualificationIds'
> => ({
  headcount: 1,
  assignedMemberIds: [],
  requiredQualificationIds: [],
});

function timesOn(date: LocalDate, kind: string): { startsAt: Instant; endsAt: Instant } {
  const [start, end] = HOURS[kind] ?? ['00:00', '00:00'];
  const startsAt = instantOf(date, start, TZ);
  return { startsAt, endsAt: instantOf(end <= start ? addDays(date, 1) : date, end, TZ) };
}

export function held(shift: Shift, stageId: string | null = 'stage-1'): HeldShift {
  const { id, startsAt, endsAt, date, categoryIds } = shift;
  return { id, startsAt, endsAt, date, categoryIds, stageId };
}

export const MEMBER: Member = { id: 'm-1', qualificationIds: [], restrictedCategoryIds: [] };

/** A turns stage's parameters as the suggested template sets them: 3 rounds of 1 pick, 30 minutes. */
export const ROUNDS_PARAMS: RoundsParams = {
  rounds: 3,
  picksPerRound: 1,
  mode: 'turns',
  turnMinutes: 30,
  quietHours: { from: '23:00', to: '07:00' },
  order: 'lottery',
  orderBetweenRounds: 'reversed',
};

/** The clock of the check and swap tests: Sunday morning, before the fixture week's shifts. */
export const NOW = instantOf('2026-12-06', '09:00', TZ);
/** Loose limits, so a case fails only on the rule it is about. */
export const LOOSE: RuleSet = { ...TEMPLATE, total: { min: null, max: null }, quotas: [] };
export const OPEN: Picking = { open: true, stageId: 'stage-1', cap: null };

const CHECK_DEFAULTS: CheckInput = {
  rules: LOOSE,
  override: null,
  shift: shiftOn('2026-12-08', 'day'),
  member: MEMBER,
  held: [],
  adjacent: [],
  otherOrgs: [],
  actor: 'member',
  now: NOW,
  picking: OPEN,
};

/** A checkAssignment input: a member picking a free day shift in an open window, with `overrides`. */
export const checkInput = (overrides: Partial<CheckInput>): CheckInput => ({
  ...CHECK_DEFAULTS,
  ...overrides,
});

/** What checkAssignment answers for `checkInput(overrides)`: its code, or 'ok'. */
export const checkCode = (overrides: Partial<CheckInput>): string => {
  const result = checkAssignment(checkInput(overrides));
  return result.ok ? 'ok' : result.code;
};
