// A rule set as the audit log keeps it — IDs and numbers under stable keys, never a label (free text).
import type { RuleSet } from './types.ts';

type Value = number | null | string[];
export type RuleValues = Record<string, Value>;

/** Every limit of a rule set under a key that names its rule by ID. */
export function ruleValues(rules: RuleSet): RuleValues {
  return {
    'total.min': rules.total.min,
    'total.max': rules.total.max,
    restHours: rules.restHours,
    ...Object.fromEntries(rules.quotas.flatMap(quotaEntries)),
    ...Object.fromEntries(
      rules.noConsecutive.map((rule): [string, Value] => [
        `noConsecutive.${rule.id}`,
        [...rule.selector],
      ]),
    ),
  };
}

const quotaEntries = (quota: RuleSet['quotas'][number]): [string, Value][] => [
  [`quota.${quota.id}.min`, quota.min],
  [`quota.${quota.id}.max`, quota.max],
  [`quota.${quota.id}.selector`, [...quota.selector]],
];

const same = (a: Value | undefined, b: Value | undefined): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((item, index) => item === b[index])
    : a === b;

/** The keys whose value differs, with the value on each side; a rule missing on one side is null there. */
export function changedRuleValues(
  before: RuleSet,
  after: RuleSet,
): { before: RuleValues; after: RuleValues } {
  const [old, next] = [ruleValues(before), ruleValues(after)];
  const keys = [...new Set([...Object.keys(old), ...Object.keys(next)])].filter(
    (key) => !same(old[key], next[key]),
  );
  return {
    before: Object.fromEntries(keys.map((key) => [key, old[key] ?? null])),
    after: Object.fromEntries(keys.map((key) => [key, next[key] ?? null])),
  };
}

/** Every category a rule set names. */
export function ruleCategoryIds(rules: RuleSet): string[] {
  return [
    ...new Set([
      ...rules.quotas.flatMap((quota) => quota.selector),
      ...rules.noConsecutive.flatMap((rule) => rule.selector),
    ]),
  ];
}
