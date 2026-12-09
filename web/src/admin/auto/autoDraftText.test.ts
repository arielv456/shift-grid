// The auto-assign screen's texts: reasons, what a member still lacks, skipped members, action
// errors, the messages with values and the elapsed time.
import { DRAFT_REASON_CODES, type RuleSet } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import he from '../../i18n/he.json';
import { t, type MessageKey } from '../../i18n/index.ts';
import {
  actionErrorText,
  elapsedText,
  missingText,
  reasonText,
  ruleLabel,
  skippedText,
} from './autoDraft.ts';

const RULES: RuleSet = {
  v: 1,
  total: { min: 2, max: 3 },
  quotas: [{ id: 'q-night', label: 'night', selector: ['cat-night'], min: 1, max: null }],
  restHours: 8,
  noConsecutive: [{ id: 'nc-1', selector: ['cat-night', 'cat-evening'] }],
} as unknown as RuleSet;
const categoryName = (id: string): string =>
  ({ 'cat-night': 'Night', 'cat-evening': 'Evening' })[id] ?? '';

describe('reason texts', () => {
  it('has a Hebrew label for every draft reason code', () => {
    const labels = he.autoDraft.reason as Record<string, string>;
    for (const code of DRAFT_REASON_CODES) {
      expect(reasonText(code)).toBe(labels[code]);
      expect(reasonText(code)).not.toBe('');
    }
  });

  it('names the rule of a skipped place when it has one', () => {
    const text = skippedText({ code: 'QUOTA_MAX', ruleId: 'q-night' }, RULES, categoryName);
    expect(text).toContain(he.autoDraft.reason.QUOTA_MAX);
    expect(text).toContain('night');
  });

  it('gives the plain reason when the rule is the total or unknown', () => {
    expect(skippedText({ code: 'TOTAL_MAX', ruleId: 'total' }, RULES, categoryName)).toBe(
      he.autoDraft.reason.TOTAL_MAX,
    );
    expect(skippedText({ code: 'REST' }, RULES, categoryName)).toBe(he.autoDraft.reason.REST);
  });

  it('names a no-consecutive rule by its categories', () => {
    expect(ruleLabel('nc-1', RULES, categoryName)).toBe('Night / Evening');
    expect(ruleLabel('missing', RULES, categoryName)).toBe('');
  });
});

describe('missingText', () => {
  it('words a quota by its label and the total as a number of shifts', () => {
    const text = missingText(
      [
        { ruleId: 'q-night', deficit: 1 },
        { ruleId: 'total', deficit: 2 },
      ],
      RULES,
    );
    expect(text).toContain('night');
    expect(text).toContain('2');
    expect(text).toContain(' · ');
  });

  it('falls back to a number of shifts for a quota deleted since the run', () => {
    expect(missingText([{ ruleId: 'q-gone', deficit: 3 }], RULES)).toContain('3');
  });
});

describe('actionErrorText', () => {
  it('says a lost run answer may still be working, not that nothing was saved', () => {
    expect(actionErrorText('NETWORK', 'run')).toBe(he.autoDraft.error.stillWorking);
    expect(actionErrorText('NETWORK', 'edit')).toBe(he.errors.NETWORK);
  });

  it('uses the screen own words for codes the general text gets wrong here', () => {
    expect(actionErrorText('NOT_DRAFT', 'publish')).toBe(he.autoDraft.error.NOT_DRAFT);
    expect(actionErrorText('PUBLISHING', 'edit')).toBe(he.autoDraft.error.PUBLISHING);
    expect(actionErrorText('PERIOD_CLOSED', 'run')).toBe(he.autoDraft.error.PERIOD_CLOSED);
  });

  it('falls back to the general text for common codes', () => {
    expect(actionErrorText('RATE_LIMITED', 'run')).toBe(he.errors.RATE_LIMITED);
  });
});

describe('the screen messages with values', () => {
  const cases: [MessageKey, Record<string, string | number>, string[]][] = [
    ['autoDraft.summary', { assigned: 6, total: 8 }, ['6', '8']],
    ['autoDraft.summary', { assigned: 0, total: 1 }, ['0']],
    [
      'autoDraft.reasonCount',
      { reason: 'R', count: 1, member: 'guard', members: 'guards' },
      ['R', 'guard'],
    ],
    [
      'autoDraft.reasonCount',
      { reason: 'R', count: 3, member: 'guard', members: 'guards' },
      ['3', 'guards'],
    ],
    ['autoDraft.published.text', { published: 5, skipped: 0 }, ['5']],
    ['autoDraft.published.text', { published: 1, skipped: 2 }, ['2']],
    ['autoDraft.published.toast', { count: 4 }, ['4']],
    ['autoDraft.published.toastCount', { count: 7 }, ['7']],
    ['autoDraft.confirmPublish.line', { count: 9, members: 3 }, ['9', '3']],
    ['autoDraft.publishing.progress', { done: 2, total: 5 }, ['2', '5']],
    ['autoDraft.running.elapsed', { time: '0:42' }, ['0:42']],
    ['autoDraft.assigned', { count: 6 }, ['6']],
    ['autoDraft.unassigned', { count: 2 }, ['2']],
    ['autoDraft.incomplete', { count: 1 }, ['1']],
    ['autoDraft.skipped', { count: 3 }, ['3']],
    ['autoDraft.remove', { name: 'Dana' }, ['Dana']],
  ];

  it.each(cases)('formats %s with its values', (key, values, expected) => {
    const text = t(key, values);
    for (const part of expected) expect(text).toContain(part);
  });
});

describe('elapsedText', () => {
  it('shows minutes and two-digit seconds', () => {
    expect(elapsedText(0)).toBe('0:00');
    expect(elapsedText(42_400)).toBe('0:42');
    expect(elapsedText(125_000)).toBe('2:05');
    expect(elapsedText(-5)).toBe('0:00');
  });
});
