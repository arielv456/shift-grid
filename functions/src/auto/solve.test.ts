import { describe, expect, it } from 'vitest';
import { addDays, instantOf, type AutoInput, type AutoMember, type Shift } from '@shift-grid/rules';
import { RULES, makeWorld } from './synthetic-world.ts';
import { solveDraft } from './solve.ts';

const TZ = 'Asia/Jerusalem';
const START = '2031-02-02';
const HOURS = {
  day: ['06:00', '14:00'],
  evening: ['14:00', '22:00'],
  night: ['22:00', '06:00'],
} as const;

function shift(
  id: string,
  day: number,
  kind: keyof typeof HOURS,
  extra: Partial<Shift> = {},
): Shift {
  const date = addDays(START, day);
  const [from, to] = HOURS[kind];
  return {
    id,
    startsAt: instantOf(date, from, TZ),
    endsAt: instantOf(to <= from ? addDays(date, 1) : date, to, TZ),
    date,
    categoryIds: [kind],
    headcount: 1,
    assignedMemberIds: [],
    requiredQualificationIds: [],
    ...extra,
  };
}

const member = (id: string, extra: Partial<AutoMember> = {}): AutoMember => ({
  id,
  qualificationIds: [],
  restrictedCategoryIds: [],
  override: null,
  held: [],
  adjacent: [],
  ...extra,
});

const world = (
  shifts: Shift[],
  members: AutoMember[],
  extra: Partial<AutoInput> = {},
): AutoInput => ({
  rules: RULES,
  scope: 'all',
  shifts,
  members,
  preferences: {},
  now: instantOf(START, '00:00', TZ),
  ...extra,
});

describe('solveDraft (HiGHS)', () => {
  it('finds the one draft that fills every place, meets every minimum and honours every preference', async () => {
    const { draft } = await solveDraft(
      world(
        [
          shift('s-1', 0, 'night'),
          shift('s-2', 1, 'evening'),
          shift('s-3', 2, 'day'),
          shift('s-4', 3, 'evening'),
        ],
        [member('m-b'), member('m-a')],
        {
          preferences: {
            'm-a': { 's-1': 'prefer', 's-3': 'prefer' },
            'm-b': { 's-2': 'prefer', 's-4': 'prefer' },
          },
        },
      ),
    );
    expect(draft).toEqual({
      isOptimal: true,
      assignments: [
        { shiftId: 's-1', memberId: 'm-a' },
        { shiftId: 's-2', memberId: 'm-b' },
        { shiftId: 's-3', memberId: 'm-a' },
        { shiftId: 's-4', memberId: 'm-b' },
      ],
      unassigned: [],
      incomplete: [],
    });
  });

  it('gives a shift to the member with fewer first (fairness)', async () => {
    const taken = shift('s-0', 5, 'evening', { assignedMemberIds: ['m-a'] });
    const open = { ...RULES, total: { min: null, max: 3 }, quotas: [] };
    const { draft } = await solveDraft(
      world(
        [taken, shift('s-1', 0, 'evening'), shift('s-2', 2, 'evening'), shift('s-3', 4, 'evening')],
        [member('m-a', { held: [{ ...taken, stageId: null }] }), member('m-b')],
        { rules: open },
      ),
    );
    // m-a holds one already: two for m-b and one for m-a leaves both with two.
    expect(draft.assignments.filter((item) => item.memberId === 'm-b')).toHaveLength(2);
    expect(draft.assignments).toHaveLength(3);
  });

  it('explains what it could not do when no draft meets the rules', async () => {
    const { draft } = await solveDraft(
      world(
        [shift('s-1', 0, 'day'), shift('s-2', 1, 'evening', { requiredQualificationIds: ['q-x'] })],
        [member('m-a')],
      ),
    );
    expect(draft).toEqual({
      isOptimal: true,
      assignments: [{ shiftId: 's-1', memberId: 'm-a' }],
      unassigned: [{ shiftId: 's-2', places: 1, reasons: [{ code: 'NOT_QUALIFIED', count: 1 }] }],
      incomplete: [
        {
          memberId: 'm-a',
          missing: [
            { ruleId: 'total', deficit: 1 },
            { ruleId: 'q-late', deficit: 1 },
          ],
        },
      ],
    });
  });

  it('returns an empty draft without running the solver when nobody can take anything', async () => {
    const { draft, stats } = await solveDraft(world([shift('s-1', 0, 'night')], []));
    expect(draft.assignments).toEqual([]);
    expect(draft.unassigned).toEqual([{ shiftId: 's-1', places: 1, reasons: [] }]);
    expect(stats.variables).toBe(0);
  });

  it('gives the same draft for the same input, in any order (determinism)', async () => {
    const input = makeWorld({
      members: 40,
      shifts: 100,
      seed: '0123456789abcdef0123456789abcdef',
      existing: 0.1,
    });
    const first = await solveDraft(input);
    const second = await solveDraft({
      ...input,
      shifts: [...input.shifts].reverse(),
      members: [...input.members].reverse(),
    });
    expect(first.draft.isOptimal).toBe(true);
    expect(first.draft.assignments.length).toBeGreaterThan(0);
    expect(second.draft).toEqual(first.draft);
  });
});
