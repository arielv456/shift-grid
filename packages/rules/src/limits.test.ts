import { describe, expect, it } from 'vitest';
import { held, shiftOn, TEMPLATE } from './fixtures.ts';
import { effectiveRules, memberStatus, reserveBlock } from './limits.ts';
import type { RuleSet } from './types.ts';

const cats = (...kinds: string[]): { categoryIds: string[] }[] =>
  kinds.map((kind) => ({ categoryIds: [kind] }));

describe('effectiveRules', () => {
  it('returns the period rules when there is no override', () => {
    expect(effectiveRules(TEMPLATE, null)).toEqual(TEMPLATE);
  });

  it('leaves nothing missing for a full exemption, total {0,0}', () => {
    const effective = effectiveRules(TEMPLATE, { total: { min: 0, max: 0 } });
    expect(effective.total).toEqual({ min: 0, max: 0 });
    expect(effective.quotas.find((q) => q.id === 'q-evening-night')?.min).toBe(0);
    expect(memberStatus(effective, []).complete).toBe(true);
  });

  it('clamps total.min to total.max and a quota min to the total max', () => {
    const rules: RuleSet = {
      ...TEMPLATE,
      total: { min: 5, max: 3 },
      quotas: [{ id: 'q', label: 'night', selector: ['night'], min: 4, max: null }],
    };
    const effective = effectiveRules(rules, null);
    expect(effective.total.min).toBe(3);
    expect(effective.quotas[0]?.min).toBe(3);
  });

  it('ignores an override for a quota the period no longer has', () => {
    const override = { quotas: { 'q-removed': { min: 5, max: 5 } } };
    expect(effectiveRules(TEMPLATE, override)).toEqual(TEMPLATE);
  });

  it('replaces only the overridden quota and keeps unlimited values unlimited', () => {
    const effective = effectiveRules(TEMPLATE, { quotas: { 'q-day': { min: null, max: 2 } } });
    expect(effective.quotas.find((q) => q.id === 'q-day')?.max).toBe(2);
    expect(effective.quotas.find((q) => q.id === 'q-shabbat')?.max).toBe(1);
    const open = effectiveRules({ ...TEMPLATE, total: { min: 1, max: null } }, null);
    expect(open.total).toEqual({ min: 1, max: null });
    expect(open.quotas.find((q) => q.id === 'q-evening-night')?.min).toBe(1);
  });
});

describe('memberStatus', () => {
  it('reports the total and the quota as missing for a member with no shifts', () => {
    const status = memberStatus(TEMPLATE, []);
    expect(status).toMatchObject({ count: 0, complete: false });
    expect(status.missing).toEqual([
      { ruleId: 'total', deficit: 2 },
      { ruleId: 'q-evening-night', deficit: 1 },
    ]);
  });

  it('reports both the total and the quota when one day shift is held', () => {
    const status = memberStatus(TEMPLATE, cats('day'));
    expect(status.missing).toEqual([
      { ruleId: 'total', deficit: 1 },
      { ruleId: 'q-evening-night', deficit: 1 },
    ]);
    expect(status.byQuota.find((q) => q.ruleId === 'q-day')).toMatchObject({ count: 1, met: true });
  });

  it('is complete when every minimum is met', () => {
    const status = memberStatus(TEMPLATE, cats('day', 'night'));
    expect(status).toMatchObject({ count: 2, complete: true, missing: [] });
  });

  it('counts a shift with two categories in every quota it matches', () => {
    const status = memberStatus(TEMPLATE, [{ categoryIds: ['night', 'shabbat'] }]);
    expect(status.byQuota.map((q) => q.count)).toEqual([0, 1, 1]);
  });
});

describe('reserveBlock', () => {
  const dayMaxTwo: RuleSet = {
    ...TEMPLATE,
    quotas: TEMPLATE.quotas.map((q) => (q.id === 'q-day' ? { ...q, max: 2 } : q)),
  };

  it('blocks a second day shift that would leave no room for the evening-or-night minimum', () => {
    const first = held(shiftOn('2026-12-07', 'day'));
    expect(reserveBlock(dayMaxTwo, [first], ['day'])).toEqual({
      ruleId: 'q-evening-night',
      label: 'evening or night',
    });
  });

  it('allows the pick that itself satisfies the minimum', () => {
    const first = held(shiftOn('2026-12-07', 'day'));
    expect(reserveBlock(dayMaxTwo, [first], ['night'])).toBeNull();
  });

  it('allows a first day shift while one place is still left for the minimum', () => {
    expect(reserveBlock(dayMaxTwo, [], ['day'])).toBeNull();
  });

  it('adds up every unmet minimum and names the first one that no longer fits', () => {
    const rules: RuleSet = {
      ...TEMPLATE,
      total: { min: 2, max: 2 },
      quotas: [
        { id: 'q-evening', label: 'evening', selector: ['evening'], min: 1, max: null },
        { id: 'q-night', label: 'night', selector: ['night'], min: 1, max: null },
      ],
    };
    expect(reserveBlock(rules, [], ['day'])).toEqual({ ruleId: 'q-evening', label: 'evening' });
    expect(reserveBlock(rules, [], ['evening'])).toBeNull();
    expect(reserveBlock(rules, cats('evening'), ['evening'])).toEqual({
      ruleId: 'q-night',
      label: 'night',
    });
  });

  it('never blocks when the total has no maximum', () => {
    const open = { ...dayMaxTwo, total: { min: 2, max: null } };
    expect(reserveBlock(open, cats('day', 'day', 'day'), ['day'])).toBeNull();
  });
});
