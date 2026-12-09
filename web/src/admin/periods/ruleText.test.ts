import { describe, expect, it } from 'vitest';
import { t } from '../../i18n/index.ts';
import { totalText } from './ruleText.ts';

describe('the total per member in words', () => {
  it('says "exactly" when the floor and the ceiling are the same', () => {
    expect(totalText({ min: 2, max: 2 })).toBe(t('periods.rules.totalExact', { count: 2 }));
  });

  it('says a range when they differ', () => {
    expect(totalText({ min: 1, max: 3 })).toBe(t('periods.rules.totalRange', { min: 1, max: 3 }));
  });

  it('says a floor or a ceiling when only one is set', () => {
    expect(totalText({ min: 2, max: null })).toBe(t('periods.rules.totalMin', { count: 2 }));
    expect(totalText({ min: null, max: 4 })).toBe(t('periods.rules.totalMax', { count: 4 }));
  });

  it('says there is no limit when neither is set', () => {
    expect(totalText({ min: null, max: null })).toBe(t('periods.rules.totalNone'));
  });

  it('keeps 0 as a real limit, not as empty', () => {
    expect(totalText({ min: 0, max: 0 })).toBe(t('periods.rules.totalExact', { count: 0 }));
  });
});
