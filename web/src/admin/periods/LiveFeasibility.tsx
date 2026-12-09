// The feasibility result on a published period's page: all clear, not checked yet, or the most
// important issue in words — the first error, else "will stay empty" — with how many more and the way to
// the details. Lesser warnings alone stay a count. Used by the desktop's figure card and the
// phone's summary card.
import { Check, CircleAlert } from 'lucide-react';
import { ButtonLink } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import { headlineIssue } from '../overview/overview.ts';
import styles from '../overview/overview.module.css';
import type { AdminPeriodData } from '../overview/useAdminPeriod.ts';
import { issueText } from './FeasibilityTab.tsx';

type Issues = NonNullable<AdminPeriodData['feasibility']>['issues'];

function FeasibilityOk() {
  return (
    <>
      <strong className={styles.statOk}>
        <Check size={SIZE.iconMedium} aria-hidden="true" />
        <span>{t('overview.feasibilityOk')}</span>
      </strong>
      <span className={styles.statLabel}>{t('overview.feasibilityOkText')}</span>
    </>
  );
}

const countOf = (issues: Issues, severity: 'error' | 'warning'): number =>
  issues.filter((issue) => issue.severity === severity).length;

const countText = (issues: Issues): string =>
  [
    countOf(issues, 'error') > 0
      ? t('overview.feasibilityErrors', { count: countOf(issues, 'error') })
      : '',
    countOf(issues, 'warning') > 0
      ? t('overview.feasibilityWarnings', { count: countOf(issues, 'warning') })
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

/** The headline issue's sentence and how many more, or the counts when no issue is told in words. */
function issuesLine(data: AdminPeriodData, issues: Issues): string {
  const headline = headlineIssue(issues);
  if (headline === null) return countText(issues);
  const names = { rules: data.period.rules, members: data.members, posts: data.posts };
  const sentence = issueText(headline.issue, names);
  if (headline.more === 0) return sentence;
  return `${sentence} ${t('overview.feasibilityMore', { count: headline.more })}`;
}

function DetailsLink({ periodId }: { periodId: string }) {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}/admin/periods/${periodId}?tab=feasibility`} variant="compact">
      {t('overview.feasibilityLink')}
    </ButtonLink>
  );
}

function FeasibilityIssues({ data, issues }: { data: AdminPeriodData; issues: Issues }) {
  return (
    <>
      <p className={styles.feasibilityLine}>
        <CircleAlert size={SIZE.iconMedium} aria-hidden="true" />
        <span>{issuesLine(data, issues)}</span>
      </p>
      <DetailsLink periodId={data.periodId} />
    </>
  );
}

export function FeasibilityState({ data }: { data: AdminPeriodData }): React.JSX.Element {
  const { feasibility } = data;
  if (feasibility === null) return <strong>{t('overview.feasibilityPending')}</strong>;
  if (feasibility.issues.length === 0) return <FeasibilityOk />;
  return <FeasibilityIssues data={data} issues={feasibility.issues} />;
}
