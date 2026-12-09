import { describe, expect, it } from 'vitest';
import { changedRuleValues, ruleCategoryIds, ruleValues } from './rule-values.ts';
import type { RuleSet } from './types.ts';

const rules: RuleSet = {
  v: 1,
  total: { min: 2, max: 2 },
  quotas: [
    { id: 'q-day', label: 'day shifts', selector: ['c-day'], min: null, max: 1 },
    { id: 'q-late', label: 'evening or night', selector: ['c-eve', 'c-night'], min: 1, max: null },
  ],
  restHours: 8,
  noConsecutive: [{ id: 'n-night', selector: ['c-night'] }],
};

describe('a rule set as audit values', () => {
  it('keys every limit by its rule ID and never carries a label', () => {
    const values = ruleValues(rules);
    expect(values).toMatchObject({
      'total.min': 2,
      restHours: 8,
      'quota.q-day.max': 1,
      'quota.q-late.selector': ['c-eve', 'c-night'],
      'noConsecutive.n-night': ['c-night'],
    });
    expect(JSON.stringify(values)).not.toContain('day shifts');
  });

  it('reports only what changed, with null for a rule that exists on one side only', () => {
    const next: RuleSet = {
      ...rules,
      total: { min: 1, max: 2 },
      quotas: [
        { id: 'q-day', label: 'renamed', selector: ['c-day'], min: null, max: 1 },
        { id: 'q-new', label: 'new', selector: ['c-eve'], min: null, max: 3 },
      ],
    };
    const change = changedRuleValues(rules, next);
    expect(change.before).toEqual({
      'total.min': 2,
      'quota.q-late.min': 1,
      'quota.q-late.max': null,
      'quota.q-late.selector': ['c-eve', 'c-night'],
      'quota.q-new.min': null,
      'quota.q-new.max': null,
      'quota.q-new.selector': null,
    });
    expect(change.after['total.min']).toBe(1);
    expect(change.after['quota.q-new.selector']).toEqual(['c-eve']);
    expect(change.after['quota.q-late.selector']).toBeNull();
    expect(changedRuleValues(rules, rules)).toEqual({ before: {}, after: {} });
  });

  it('lists each category a rule names once', () => {
    expect(ruleCategoryIds(rules).sort()).toEqual(['c-day', 'c-eve', 'c-night']);
  });
});
