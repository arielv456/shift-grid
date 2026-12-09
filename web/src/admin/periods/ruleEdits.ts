// The rules editor's changes, each a new rule set from the one before it.
import type { RuleSet } from '@shift-grid/rules';

export type Quota = RuleSet['quotas'][number];
type Selected = { selector: string[] };

const newId = (prefix: string): string => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

/** A rule about exactly this one category. */
export const isSingle = (rule: Selected, id: string): boolean =>
  rule.selector.length === 1 && rule.selector[0] === id;

/** "No two in a row" for one category, switched on or off. */
export const withConsecutive = (all: RuleSet, categoryId: string, isOn: boolean): RuleSet => ({
  ...all,
  noConsecutive: isOn
    ? [...all.noConsecutive, { id: newId('nc'), selector: [categoryId] }]
    : all.noConsecutive.filter((rule) => !isSingle(rule, categoryId)),
});

export const withoutConsecutive = (all: RuleSet, ruleId: string): RuleSet => ({
  ...all,
  noConsecutive: all.noConsecutive.filter((item) => item.id !== ruleId),
});

export const withQuota = (all: RuleSet, id: string, change: Partial<Quota>): RuleSet => ({
  ...all,
  quotas: all.quotas.map((quota) => (quota.id === id ? { ...quota, ...change } : quota)),
});

export const withNewQuota = (all: RuleSet): RuleSet => ({
  ...all,
  quotas: [...all.quotas, { id: newId('q'), label: '', selector: [], min: null, max: null }],
});

export const withoutQuota = (all: RuleSet, id: string): RuleSet => ({
  ...all,
  quotas: all.quotas.filter((item) => item.id !== id),
});

/** A quota's categories with one more or one fewer. */
export const toggled = (selector: string[], id: string, isOn: boolean): string[] =>
  isOn ? [...selector, id] : selector.filter((item) => item !== id);

/** Every quota has a name and at least one category. */
export const isComplete = (rules: RuleSet): boolean =>
  rules.quotas.every((quota) => quota.label.trim() !== '' && quota.selector.length > 0);

export const trimmed = (rules: RuleSet): RuleSet => ({
  ...rules,
  quotas: rules.quotas.map((quota) => ({ ...quota, label: quota.label.trim() })),
});
