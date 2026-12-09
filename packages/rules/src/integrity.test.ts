import { describe, expect, it } from 'vitest';
import { shiftOn, TEMPLATE } from './fixtures.ts';
import { integrityProblems, type IntegrityInput } from './integrity.ts';
import { memberStatus } from './limits.ts';
import type { Assignment } from './schema/period.ts';

const assignment = (id: string, memberId: string): Assignment => ({
  id,
  memberId,
  displayName: 'חבר',
  source: 'pick',
  stageId: 'stage-1',
  round: null,
  at: 0,
  by: memberId,
});

const night = { ...shiftOn('2031-03-02', 'night', { id: 'night' }), assignments: [] };
const evening = { ...shiftOn('2031-03-03', 'evening', { id: 'evening' }), assignments: [] };

/** The state the shifts give, built the way the callables build it. */
function stateOf(shifts: IntegrityInput['shifts'], memberId: string) {
  const items = shifts.flatMap((shift) =>
    shift.assignments
      .filter((item) => item.memberId === memberId)
      .map((item) => ({
        assignmentId: item.id,
        shiftId: shift.id,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
        date: shift.date,
        categoryIds: shift.categoryIds,
        stageId: item.stageId,
        round: item.round,
        source: item.source,
      })),
  );
  const { complete, missing } = memberStatus(TEMPLATE, items);
  return { items, complete, missing };
}

function world(): IntegrityInput {
  const shifts = [
    { ...night, assignments: [assignment('a-1', 'm-1')] },
    { ...evening, assignments: [assignment('a-2', 'm-1'), assignment('a-3', 'm-2')] },
  ];
  return {
    rules: TEMPLATE,
    shifts,
    states: new Map([
      ['m-1', stateOf(shifts, 'm-1')],
      ['m-2', stateOf(shifts, 'm-2')],
    ]),
    overrides: new Map(),
  };
}

describe('integrityProblems', () => {
  it('finds nothing when every state matches the shifts', () => {
    expect(integrityProblems(world())).toEqual([]);
  });

  it('catches a simulated mismatch: an assignment the state does not list', () => {
    const input = world();
    const state = input.states.get('m-1');
    input.states.set('m-1', {
      items: state?.items.filter((item) => item.assignmentId !== 'a-2') ?? [],
      complete: state?.complete ?? false,
      missing: state?.missing ?? [],
    });
    // Completion is judged from the shifts, which did not change, so only the item is reported.
    expect(integrityProblems(input)).toEqual([
      { memberId: 'm-1', code: 'ITEM_MISSING', assignmentId: 'a-2' },
    ]);
  });

  it('reports a state item whose assignment is on no shift', () => {
    const input = world();
    input.shifts = input.shifts.map((shift) => ({
      ...shift,
      assignments: shift.assignments.filter((item) => item.id !== 'a-3'),
    }));
    expect(integrityProblems(input)).toContainEqual({
      memberId: 'm-2',
      code: 'ITEM_EXTRA',
      assignmentId: 'a-3',
    });
  });

  it('reports an item whose shift moved, and a member with assignments but no state', () => {
    const input = world();
    const [first, second] = input.shifts;
    if (!first || !second) throw new Error('two shifts');
    input.shifts = [{ ...first, startsAt: first.startsAt + 3_600_000 }, second];
    input.states.delete('m-2');
    expect(integrityProblems(input)).toEqual([
      { memberId: 'm-1', code: 'ITEM_STALE', assignmentId: 'a-1' },
      { memberId: 'm-2', code: 'STATE_MISSING', assignmentId: null },
    ]);
  });

  it('judges completion by the member override', () => {
    const input = world();
    input.overrides.set('m-2', { total: { min: 3, max: 3 } });
    expect(integrityProblems(input)).toEqual([
      { memberId: 'm-2', code: 'COMPLETION_STALE', assignmentId: null },
    ]);
  });

  it('accepts an empty state for a member with no assignments, and categories in any order', () => {
    const input = world();
    input.states.set('m-3', {
      items: [],
      complete: false,
      missing: [
        { ruleId: 'total', deficit: 2 },
        { ruleId: 'q-evening-night', deficit: 1 },
      ],
    });
    const state = input.states.get('m-1');
    input.states.set('m-1', {
      items: (state?.items ?? []).map((item) => ({
        ...item,
        categoryIds: [...item.categoryIds].reverse(),
      })),
      complete: state?.complete ?? false,
      missing: state?.missing ?? [],
    });
    expect(integrityProblems(input)).toEqual([]);
  });
});
