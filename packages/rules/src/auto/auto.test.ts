import { describe, expect, it } from 'vitest';
import { MEMBER, TEMPLATE, TZ, held, shiftOn } from '../fixtures.ts';
import { instantOf } from '../time/zone.ts';
import type { RuleSet, Shift } from '../types.ts';
import { findCandidates, type AutoInput, type AutoMember } from './candidates.ts';
import { readDraft, summarizeDraft } from './draft.ts';
import { buildModel } from './model.ts';

const NOW = instantOf('2031-02-01', '12:00', TZ);

const member = (id: string, extra: Partial<AutoMember> = {}): AutoMember => ({
  ...MEMBER,
  id,
  override: null,
  held: [],
  adjacent: [],
  ...extra,
});

const input = (
  shifts: Shift[],
  members: AutoMember[],
  extra: Partial<AutoInput> = {},
): AutoInput => ({
  rules: TEMPLATE,
  scope: 'all',
  shifts,
  members,
  preferences: {},
  now: NOW,
  ...extra,
});

/** The LP's constraint rows, each as one line of terms, sense and right-hand side. */
const rowsOf = (lp: string): string[] =>
  lp
    .split('Subject To')[1]
    ?.split('Bounds')[0]
    ?.split(/\n c\d+:\n/)
    .slice(1)
    .map((row) => row.replace(/\s+/g, ' ').trim()) ?? [];

describe('findCandidates', () => {
  it('leaves out started, full and out-of-scope shifts, and members with a maximum of 0', () => {
    const started = shiftOn('2031-02-01', 'day', { id: 'a-started' });
    const full = shiftOn('2031-02-02', 'day', { id: 'b-full', assignedMemberIds: ['m-x'] });
    const partly = shiftOn('2031-02-03', 'day', {
      id: 'c-partly',
      headcount: 2,
      assignedMemberIds: ['m-x'],
    });
    const open = shiftOn('2031-02-04', 'day', { id: 'd-open' });
    const off = member('m-off', { override: { total: { min: 0, max: 0 }, quotas: {} } });
    const all = findCandidates(
      input([open, partly, full, started], [member('m-b'), off, member('m-a')]),
    );
    expect(all.shifts.map((shift) => shift.id)).toEqual(['c-partly', 'd-open']);
    expect(all.members.map((m) => m.id)).toEqual(['m-a', 'm-b']);
    const empty = findCandidates(
      input([open, partly, full, started], [member('m-a')], { scope: 'empty' }),
    );
    expect(empty.shifts.map((shift) => shift.id)).toEqual(['d-open']);
  });

  it('drops a pair the member marked "can\'t" or a rule forbids, and marks preferred pairs', () => {
    const day = shiftOn('2031-02-02', 'day', { id: 's-day' });
    const night = shiftOn('2031-02-02', 'night', { id: 's-night' });
    const qualified = shiftOn('2031-02-03', 'evening', {
      id: 's-qual',
      requiredQualificationIds: ['q-1'],
    });
    const found = findCandidates(
      input(
        [day, night, qualified],
        [member('m-1'), member('m-2', { restrictedCategoryIds: ['night'] })],
        {
          preferences: { 'm-1': { 's-day': 'cannot', 's-night': 'prefer' } },
        },
      ),
    );
    expect(
      found.pairs.map((pair) => [
        found.shifts[pair.shift]?.id,
        found.members[pair.member]?.id,
        pair.isPreferred,
      ]),
    ).toEqual([
      ['s-night', 'm-1', true],
      ['s-day', 'm-2', false],
    ]);
  });
});

describe('buildModel', () => {
  const shifts = [
    shiftOn('2031-02-02', 'night', { id: 's-1' }),
    shiftOn('2031-02-03', 'night', { id: 's-2' }),
    shiftOn('2031-02-03', 'day', { id: 's-3' }),
    shiftOn('2031-02-04', 'evening', { id: 's-4', headcount: 2 }),
  ];
  const members = [member('m-1'), member('m-2')];

  it('writes the same text for the same input in any order (determinism)', () => {
    const a = buildModel(input(shifts, members));
    const b = buildModel(input([...shifts].reverse(), [...members].reverse()));
    expect(b.lp).toBe(a.lp);
    expect(a.lp.startsWith('Minimize')).toBe(true);
    expect(a.lp.endsWith('End')).toBe(true);
  });

  it('has a row per rule: places, maximums, minimums as deficits, time, consecutive and fairness steps', () => {
    const model = buildModel(input(shifts, members));
    const rows = rowsOf(model.lp);
    // Pairs, per member in shift-ID order: m-1 → x0..x3 (..), m-2 → x4..x7.
    expect(model.candidates.pairs).toHaveLength(8);
    expect(rows).toContain('+ x0 + x4 <= 1');
    expect(rows).not.toContain('+ x3 + x7 <= 2');
    expect(rows).toContain('+ x0 + x1 + x2 + x3 <= 2');
    expect(rows).toContain('+ x0 + x1 + x2 + x3 + d0_t >= 2');
    expect(rows).toContain('+ x0 + x1 + x3 + d0_q1 >= 1');
    // The night of the 2nd ends at 06:00 when the day shift of the 3rd starts: one or the other (rest).
    expect(rows).toContain('+ x0 + x2 <= 1');
    expect(rows).toContain('+ y0_0_20310202 + y0_0_20310203 <= 1');
    expect(rows).toContain('+ x0 - y0_0_20310202 <= 0');
    expect(rows).toContain('+ l0_1 + l0_2 - x0 - x1 - x2 - x3 = 0');
    expect(model.lp).toContain('+ 1000000 d0_t');
    expect(model.lp).toContain('- 10000 x0');
    expect(model.lp).toContain('+ 2 l0_2');
    expect(model.size.variables).toBe(8 + 4 + 4 + 4);
    expect(model.size.rows).toBe(rows.length);
  });

  it('allows a gap of exactly the rest hours and forbids one a minute shorter, as checkAssignment does', () => {
    const first = shiftOn('2031-02-02', 'evening', { id: 'r-1' });
    const startAfter = (gapMs: number): Partial<Shift> => ({
      startsAt: first.endsAt + gapMs,
      endsAt: first.endsAt + gapMs + 4 * 3_600_000,
    });
    const restMs = TEMPLATE.restHours * 3_600_000;
    const exact = shiftOn('2031-02-03', 'evening', { id: 'r-2', ...startAfter(restMs) });
    const close = shiftOn('2031-02-03', 'evening', { id: 'r-2', ...startAfter(restMs - 60_000) });
    // Evenings have no maximum, so the only row naming both is rest. One member: x0 is, x1 is.
    expect(rowsOf(buildModel(input([first, exact], [member('m-1')])).lp)).not.toContain(
      '+ x0 + x1 <= 1',
    );
    expect(rowsOf(buildModel(input([first, close], [member('m-1')])).lp)).toContain(
      '+ x0 + x1 <= 1',
    );
  });

  it('counts what the member holds against maximums, minimums and fairness, and rewards a preference', () => {
    const taken = shiftOn('2031-02-06', 'evening', { id: 's-0', assignedMemberIds: ['m-1'] });
    const model = buildModel(
      input([...shifts, taken], [member('m-1', { held: [held(taken)] })], {
        preferences: { 'm-1': { 's-3': 'prefer' } },
      }),
    );
    const rows = rowsOf(model.lp);
    expect(rows).toContain('+ x0 + x1 + x2 + x3 <= 1');
    expect(rows).toContain('+ x0 + x1 + x2 + x3 + d0_t >= 1');
    expect(rows.some((row) => row.includes('d0_q1'))).toBe(false);
    expect(model.lp).toContain('- 10100 x2');
    expect(model.lp).toContain('+ 2 l0_1');
  });

  it('lets a member without a maximum take as many as fit, and needs no row a shift cannot exceed', () => {
    const open: RuleSet = {
      ...TEMPLATE,
      total: { min: null, max: null },
      quotas: [],
      noConsecutive: [],
    };
    const model = buildModel(input(shifts, [member('m-1')], { rules: open }));
    const rows = rowsOf(model.lp);
    expect(rows).toContain('+ l0_1 + l0_2 + l0_3 + l0_4 - x0 - x1 - x2 - x3 = 0');
    expect(rows.some((row) => row.includes('d0_'))).toBe(false);
    expect(model.lp).toContain(' 0 <= l0_4 <= 1');
  });
});

describe('readDraft', () => {
  const day = shiftOn('2031-02-02', 'day', { id: 's-day' });
  const night = shiftOn('2031-02-02', 'night', { id: 's-night' });
  const evening = shiftOn('2031-02-03', 'evening', { id: 's-eve' });

  it('reads the chosen places, sorted, and reports what members still miss', () => {
    const world = input([night, day, evening], [member('m-2'), member('m-1')]);
    const model = buildModel(world);
    const index = (shiftId: string, memberId: string): number =>
      model.candidates.pairs.findIndex(
        (pair) =>
          model.candidates.shifts[pair.shift]?.id === shiftId &&
          model.candidates.members[pair.member]?.id === memberId,
      );
    const draft = readDraft(world, model, {
      status: 'optimal',
      values: {
        [`x${String(index('s-night', 'm-1'))}`]: 1,
        [`x${String(index('s-day', 'm-1'))}`]: 0.9999,
        [`x${String(index('s-eve', 'm-2'))}`]: 1,
        [`x${String(index('s-day', 'm-2'))}`]: 1e-9,
      },
    });
    expect(draft.isOptimal).toBe(true);
    expect(draft.assignments).toEqual([
      { shiftId: 's-day', memberId: 'm-1' },
      { shiftId: 's-eve', memberId: 'm-2' },
      { shiftId: 's-night', memberId: 'm-1' },
    ]);
    expect(draft.unassigned).toEqual([]);
    expect(draft.incomplete).toEqual([
      { memberId: 'm-2', missing: [{ ruleId: 'total', deficit: 1 }] },
    ]);
  });

  it('explains every empty place with each member\'s first reason, the "can\'t" marks and members left out', () => {
    const qualified = shiftOn('2031-02-05', 'evening', {
      id: 's-qual',
      requiredQualificationIds: ['q-1'],
    });
    const world = input(
      [night, qualified],
      [
        member('m-1'),
        member('m-2', {
          qualificationIds: ['q-1'],
          override: { total: { min: 0, max: 0 }, quotas: {} },
        }),
        member('m-3', { qualificationIds: ['q-1'] }),
        member('m-4', { qualificationIds: ['q-1'] }),
      ],
      { preferences: { 'm-3': { 's-qual': 'cannot' } } },
    );
    const model = buildModel(world);
    const draft = readDraft(world, model, { status: 'timeLimit', values: {} });
    expect(draft.isOptimal).toBe(false);
    expect(draft.assignments).toEqual([]);
    const qual = draft.unassigned.find((item) => item.shiftId === 's-qual');
    expect(qual).toEqual({
      shiftId: 's-qual',
      places: 1,
      reasons: [
        { code: 'CANNOT', count: 1 },
        { code: 'NOT_QUALIFIED', count: 1 },
        { code: 'NOT_REACHED', count: 1 },
        { code: 'TOTAL_MAX', count: 1 },
      ],
    });
    expect(draft.incomplete.map((item) => item.memberId)).toEqual(['m-1', 'm-3', 'm-4']);
  });

  it("judges the reasons on the member's drafted set", () => {
    const world = input([night, day], [member('m-1', { held: [held(evening)] })]);
    const model = buildModel(world);
    const nightPair = model.candidates.pairs.findIndex(
      (pair) => model.candidates.shifts[pair.shift]?.id === 's-night',
    );
    const draft = readDraft(world, model, {
      status: 'optimal',
      values: { [`x${String(nightPair)}`]: 1 },
    });
    expect(draft.unassigned).toEqual([
      { shiftId: 's-day', places: 1, reasons: [{ code: 'TOTAL_MAX', count: 1 }] },
    ]);
  });
});

describe('summarizeDraft', () => {
  const day = shiftOn('2031-02-02', 'day', { id: 's-day' });
  const night = shiftOn('2031-02-02', 'night', { id: 's-night' });

  it('reports a place the admin removed as REMOVED for that member, and their new deficit', () => {
    const world = input([day, night], [member('m-1')]);
    const draft = summarizeDraft(world, [{ shiftId: 's-night', memberId: 'm-1' }], {
      isOptimal: true,
      removed: [{ shiftId: 's-day', memberId: 'm-1' }],
    });
    expect(draft.assignments).toEqual([{ shiftId: 's-night', memberId: 'm-1' }]);
    expect(draft.unassigned).toEqual([
      { shiftId: 's-day', places: 1, reasons: [{ code: 'REMOVED', count: 1 }] },
    ]);
    expect(draft.incomplete).toEqual([
      { memberId: 'm-1', missing: [{ ruleId: 'total', deficit: 1 }] },
    ]);
  });

  it('leaves out places whose shift or member is gone', () => {
    const world = input([day], [member('m-1')]);
    const draft = summarizeDraft(
      world,
      [
        { shiftId: 's-gone', memberId: 'm-1' },
        { shiftId: 's-day', memberId: 'm-gone' },
      ],
      { isOptimal: true, removed: [] },
    );
    expect(draft.assignments).toEqual([]);
  });
});
