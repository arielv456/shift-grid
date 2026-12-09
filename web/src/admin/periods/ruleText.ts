// A period's rules in words: the limits under the rules editor's fields, and a quota's name in a
// sentence about it (the feasibility check, the decision sheet).
import { TOTAL_RULE_ID, type RuleSet } from '@shift-grid/rules';
import { t } from '../../i18n/index.ts';

/** The total per member: exact, a floor, a ceiling, a range, or no limit. */
export function totalText({ min, max }: { min: number | null; max: number | null }): string {
  if (min !== null && max !== null) {
    return min === max
      ? t('periods.rules.totalExact', { count: min })
      : t('periods.rules.totalRange', { min, max });
  }
  if (min !== null) return t('periods.rules.totalMin', { count: min });
  if (max !== null) return t('periods.rules.totalMax', { count: max });
  return t('periods.rules.totalNone');
}

/** A quota's name for a sentence about it; the total and an unknown rule have none. */
export function quotaLabelOf(rules: RuleSet, ruleId: string | undefined): string {
  if (ruleId === undefined || ruleId === TOTAL_RULE_ID) return '';
  return rules.quotas.find((quota) => quota.id === ruleId)?.label ?? '';
}
