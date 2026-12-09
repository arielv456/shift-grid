import { describe, expect, it } from 'vitest';
import { TEMPLATE, TZ } from '../fixtures.ts';
import type { Preference } from './candidates.ts';
import { instantOf } from '../time/zone.ts';
import type { RuleSet } from '../types.ts';
import { preferenceShortfall, type ShortfallShift } from './shortfall.ts';

const NOW = instantOf('2031-02-01', '12:00', TZ);
const ME = 'm-1';

const shift = (id: string, extra: Partial<ShortfallShift> = {}): ShortfallShift => ({
  id,
  startsAt: NOW + 24 * 3600_000,
  categoryIds: ['night'],
  assignedMemberIds: [],
  headcount: 1,
  ...extra,
});

const rules = (total: RuleSet['total'], nightMin: number | null = null): RuleSet => ({
  ...TEMPLATE,
  total,
  quotas:
    nightMin === null
      ? []
      : [{ id: 'q-night', label: 'night', selector: ['night'], min: nightMin, max: null }],
});

const run = (
  effective: RuleSet,
  marks: Record<string, Preference>,
  shifts: ShortfallShift[] = [shift('n1'), shift('n2'), shift('n3')],
  restrictedCategoryIds: string[] = [],
) =>
  preferenceShortfall({
    effective,
    shifts,
    markOf: (id) => marks[id] ?? 'can',
    memberId: ME,
    restrictedCategoryIds,
    now: NOW,
  });

describe('preferenceShortfall', () => {
  it('names the quota the "cannot" marks put out of reach before the total', () => {
    expect(run(rules({ min: 2, max: 3 }, 2), { n1: 'cannot', n2: 'cannot' })).toEqual({
      ruleId: 'q-night',
    });
  });

  it('falls back to the total, and is quiet while enough shifts are left', () => {
    expect(run(rules({ min: 2, max: 3 }), { n1: 'cannot', n2: 'cannot' })).toEqual({
      ruleId: 'total',
    });
    expect(run(rules({ min: 2, max: 3 }), { n1: 'cannot' })).toBeNull();
    expect(
      run(rules({ min: null, max: 3 }), { n1: 'cannot', n2: 'cannot', n3: 'cannot' }),
    ).toBeNull();
  });

  it('does not blame the marks for a shortage that exists anyway', () => {
    expect(run(rules({ min: 4, max: 4 }), {})).toBeNull();
    expect(run(rules({ min: 4, max: 4 }), { other: 'cannot' })).toBeNull();
  });

  it('counts only shifts not started, not restricted, and mine or with a free place', () => {
    const shifts = [
      shift('started', { startsAt: NOW - 1 }),
      shift('full', { assignedMemberIds: ['m-2'] }),
      shift('mine', { assignedMemberIds: [ME] }),
      shift('day', { categoryIds: ['day'] }),
      shift('n1'),
    ];
    expect(run(rules({ min: 2, max: 3 }), { n1: 'cannot' }, shifts, ['day'])).toEqual({
      ruleId: 'total',
    });
    expect(run(rules({ min: 1, max: 3 }), { n1: 'cannot' }, shifts, ['day'])).toBeNull();
  });
});
