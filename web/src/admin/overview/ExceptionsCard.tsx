// Exceptions: assignments kept as one-time exceptions after a rule change, each with the
// rule it bends. Admins only: the shift document members read never marks them.
import { formatDayDate } from '@shift-grid/rules';
import { CircleAlert } from 'lucide-react';
import { Card } from '../../components/Card.tsx';
import { t, type MessageKey } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import { SIZE } from '../../theme/tokens.ts';
import { hoursText } from '../shiftLine.ts';
import type { KeptException } from './overview.ts';
import styles from './overview.module.css';
import type { AdminPeriodData } from './useAdminPeriod.ts';

/** The rule names of the period editor's decision list, reused here. */
const RULE_KEYS: Record<string, MessageKey> = {
  TOTAL_MAX: 'periods.violation.TOTAL_MAX',
  QUOTA_MAX: 'periods.violation.QUOTA_MAX',
  OVERLAP: 'periods.violation.OVERLAP',
  REST: 'periods.violation.REST',
  CONSECUTIVE: 'periods.violation.CONSECUTIVE',
  NOT_QUALIFIED: 'periods.violation.NOT_QUALIFIED',
  RESTRICTED: 'periods.violation.RESTRICTED',
};

function rulesText(item: KeptException, data: AdminPeriodData): string {
  return item.overriddenRules
    .map(({ code, ruleId }) => {
      const key = RULE_KEYS[code];
      if (key === undefined) return t('gap.why.other');
      const label = data.period.rules.quotas.find((quota) => quota.id === ruleId)?.label ?? '';
      return t(key, { label });
    })
    .join(' · ');
}

type Props = { data: AdminPeriodData; items: KeptException[] };

const whenOf = ({ data: shift }: KeptException['shift'], data: AdminPeriodData): string =>
  [nameOf(data.categories, shift.timeCategoryId), formatDayDate(shift.date), hoursText(shift)]
    .filter(Boolean)
    .join(' ');

function ExceptionRow({ item, data }: { item: KeptException; data: AdminPeriodData }) {
  const when = whenOf(item.shift, data);
  return (
    <li className={styles.rowWrap}>
      <strong>{t('overview.exceptionWhere', { name: item.name, when })}</strong>
      <span className={styles.rowEnd}>{rulesText(item, data)}</span>
    </li>
  );
}

function ExceptionsHead({ count }: { count: number }) {
  return (
    <div className={styles.titleRow}>
      <span className={styles.warnIcon}>
        <CircleAlert size={SIZE.icon} aria-hidden="true" />
      </span>
      <h2 className={styles.cardTitle}>{t('overview.exceptions', { count })}</h2>
    </div>
  );
}

export function ExceptionsCard({ data, items }: Props): React.JSX.Element {
  return (
    <Card gap={12}>
      <ExceptionsHead count={items.length} />
      <p className={styles.hint}>{t('overview.exceptionsHint')}</p>
      <ul className={styles.rows}>
        {items.map((item) => (
          <ExceptionRow key={item.assignmentId} item={item} data={data} />
        ))}
      </ul>
    </Card>
  );
}
