import { describe, expect, it } from 'vitest';
import { canPublish, feasibility, type FeasibilityInput } from './feasibility.ts';
import { TEMPLATE, TZ } from './fixtures.ts';
import { instantOf } from './time/zone.ts';
import type { Member } from './types.ts';

const NOW = instantOf('2026-12-01', '09:00', TZ);
const member = (id: string, extra: Partial<Member> = {}): Member => ({
  id,
  qualificationIds: [],
  restrictedCategoryIds: [],
  ...extra,
});
const shift = (
  kind: string,
  headcount = 1,
  extra: Partial<FeasibilityInput['shifts'][number]> = {},
) => ({
  postId: 'gate',
  headcount,
  categoryIds: [kind],
  requiredQualificationIds: [],
  ...extra,
});

/** Two members who each need 2 shifts, one of them evening or night; four places, two of them nights. */
function input(overrides: Partial<FeasibilityInput> = {}): FeasibilityInput {
  return {
    rules: TEMPLATE,
    members: [member('m-1'), member('m-2')],
    overrides: {},
    shifts: [shift('day', 2), shift('night', 2)],
    stages: [{ id: 'st-1', startsAt: NOW + 3_600_000, endsAt: NOW + 7_200_000 }],
    selfCancelCutoffHours: 6,
    isPublishing: true,
    now: NOW,
    ...overrides,
  };
}
const codes = (overrides: Partial<FeasibilityInput>): string[] =>
  feasibility(input(overrides)).map((issue) => `${issue.level}:${issue.code}`);

describe('feasibility', () => {
  it('finds nothing wrong with a period that can be filled', () => {
    expect(feasibility(input())).toEqual([]);
    expect(canPublish(feasibility(input()))).toBe(true);
  });

  it('SETTINGS_INCOMPLETE blocks publishing until the self-cancel rule is set; 0 counts as set', () => {
    expect(codes({ selfCancelCutoffHours: null })).toEqual(['error:SETTINGS_INCOMPLETE']);
    expect(codes({ selfCancelCutoffHours: 0 })).toEqual([]);
    expect(canPublish(feasibility(input({ selfCancelCutoffHours: null })))).toBe(false);
  });

  it('NO_SHIFTS and NO_STAGES block publishing an empty draft, and only publishing', () => {
    // Rules that need nothing, so only the emptiness is reported.
    const bare = {
      shifts: [],
      stages: [],
      rules: { ...TEMPLATE, quotas: [], total: { min: null, max: 2 } },
    };
    expect(codes(bare)).toEqual(['error:NO_SHIFTS', 'error:NO_STAGES']);
    expect(codes({ stages: [] })).toEqual(['error:NO_STAGES']);
    expect(canPublish(feasibility(input({ stages: [] })))).toBe(false);
    expect(codes({ ...bare, isPublishing: false })).toEqual([]);
  });

  it('QUOTA_SUPPLY warns when members need more evening-or-night places than exist', () => {
    const issues = feasibility(input({ shifts: [shift('day', 3), shift('night', 1)] }));
    expect(canPublish(issues)).toBe(true);
    expect(issues).toContainEqual({
      level: 'warning',
      code: 'QUOTA_SUPPLY',
      ruleId: 'q-evening-night',
      params: { needed: 2, offered: 1 },
    });
  });

  it('TOTAL_SUPPLY warns and never blocks when the minimums exceed the places', () => {
    const short = { shifts: [shift('night', 3)] };
    expect(codes(short)).toEqual(['warning:TOTAL_SUPPLY']);
    expect(canPublish(feasibility(input(short)))).toBe(true);
  });

  it('uses effective limits: an exempt member needs nothing', () => {
    const overrides = { 'm-2': { total: { min: 0, max: 0 } } };
    expect(codes({ shifts: [shift('night', 2)], overrides })).toEqual([]);
  });

  it('WILL_STAY_EMPTY warns when even everyone at their maximum leaves places empty', () => {
    expect(codes({ shifts: [shift('day', 3), shift('night', 2)] })).toEqual([
      'warning:WILL_STAY_EMPTY',
    ]);
    const noMax = { ...TEMPLATE, total: { min: 2, max: null } };
    expect(codes({ rules: noMax, shifts: [shift('day', 3), shift('night', 2)] })).toEqual([]);
  });

  it('MEMBER_CANNOT_MEET warns about a member restricted from every category of a required quota', () => {
    const members = [member('m-1', { restrictedCategoryIds: ['evening', 'night'] }), member('m-2')];
    expect(feasibility(input({ members }))).toContainEqual({
      level: 'warning',
      code: 'MEMBER_CANNOT_MEET',
      ruleId: 'q-evening-night',
      params: { memberId: 'm-1' },
    });
    const partly = [member('m-1', { restrictedCategoryIds: ['night'] }), member('m-2')];
    expect(codes({ members: partly })).toEqual([]);
  });

  it('NO_QUALIFIED warns about a post nobody is qualified for', () => {
    const shifts = [
      shift('day', 2),
      shift('night', 2, { postId: 'patrol', requiredQualificationIds: ['driver'] }),
    ];
    expect(feasibility(input({ shifts }))).toContainEqual({
      level: 'warning',
      code: 'NO_QUALIFIED',
      params: { postId: 'patrol' },
    });
    const members = [member('m-1', { qualificationIds: ['driver'] }), member('m-2')];
    expect(codes({ shifts, members })).toEqual([]);
  });

  it('STAGE_IN_PAST is an error when publishing, nothing once the period is published', () => {
    const stages = [{ id: 'st-1', startsAt: NOW - 3_600_000, endsAt: NOW + 3_600_000 }];
    expect(codes({ stages })).toEqual(['error:STAGE_IN_PAST']);
    expect(codes({ stages, isPublishing: false })).toEqual([]);
    const over = [{ id: 'st-1', startsAt: NOW - 7_200_000, endsAt: NOW - 3_600_000 }];
    expect(codes({ stages: over, isPublishing: false })).toEqual([]);
    expect(codes({ stages: over })).toEqual(['error:STAGE_IN_PAST']);
  });

  it('MINIMUMS_OVER_TOTAL warns when a member quota minimums add up to more than their total', () => {
    const rules = {
      ...TEMPLATE,
      quotas: [
        { id: 'a', label: 'day', selector: ['day'], min: 2, max: null },
        { id: 'b', label: 'night', selector: ['night'], min: 2, max: null },
      ],
    };
    expect(feasibility(input({ rules }))).toContainEqual({
      level: 'warning',
      code: 'MINIMUMS_OVER_TOTAL',
      params: { members: 2 },
    });
  });

  it('ignores an override stored under a name every object has', () => {
    const overrides = { 'm-1': { quotas: {} } };
    const rules = {
      ...TEMPLATE,
      quotas: [{ id: 'constructor', label: 'night', selector: ['night'], min: 1, max: null }],
    };
    expect(codes({ rules, overrides })).toEqual([]);
  });

  it('lists errors before warnings', () => {
    const result = codes({
      selfCancelCutoffHours: null,
      shifts: [shift('day', 3), shift('night', 2)],
    });
    expect(result).toEqual(['error:SETTINGS_INCOMPLETE', 'warning:WILL_STAY_EMPTY']);
  });
});
