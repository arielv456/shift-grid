// The feasibility tab (design: A03-Period, state "feasibility"): errors block publishing, warnings do
// not. The server stores codes and IDs; names are resolved here, and every value a sentence needs is
// always passed (a missing name becomes empty), so no message can fail to format.
import type { FeasibilityDoc, MemberDoc, Post, RuleSet } from '@shift-grid/rules';
import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { useLocation } from 'react-router';
import { ButtonLink } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import styles from './periods.module.css';
import { quotaLabelOf } from './ruleText.ts';

type Issue = FeasibilityDoc['issues'][number];
type Names = { rules: RuleSet; members: Item<MemberDoc>[]; posts: Item<Post>[] };

const KEYS: Record<Issue['code'], MessageKey> = {
  SETTINGS_INCOMPLETE: 'feasibility.SETTINGS_INCOMPLETE',
  QUOTA_SUPPLY: 'feasibility.QUOTA_SUPPLY',
  TOTAL_SUPPLY: 'feasibility.TOTAL_SUPPLY',
  WILL_STAY_EMPTY: 'feasibility.WILL_STAY_EMPTY',
  MINIMUMS_OVER_TOTAL: 'feasibility.MINIMUMS_OVER_TOTAL',
  MEMBER_CANNOT_MEET: 'feasibility.MEMBER_CANNOT_MEET',
  NO_QUALIFIED: 'feasibility.NO_QUALIFIED',
  STAGE_IN_PAST: 'feasibility.STAGE_IN_PAST',
  NO_SHIFTS: 'feasibility.NO_SHIFTS',
  NO_STAGES: 'feasibility.NO_STAGES',
};

const num = (value: string | number | undefined): number => (typeof value === 'number' ? value : 0);
const text = (value: string | number | undefined): string =>
  typeof value === 'string' ? value : '';

type Params = Issue['params'];
type Found = { label: string; member: string; post: string };

function namesIn(issue: Issue, { rules, members, posts }: Names): Found {
  const { memberId, postId } = issue.params;
  return {
    label: quotaLabelOf(rules, issue.ruleId),
    member: members.find((item) => item.id === text(memberId))?.data.displayName ?? '',
    post: posts.find((item) => item.id === text(postId))?.data.name ?? '',
  };
}

const valuesOf = (
  params: Params,
  { label, member, post }: Found,
): Record<Issue['code'], Record<string, string | number>> => ({
  SETTINGS_INCOMPLETE: {},
  QUOTA_SUPPLY: { label, needed: num(params.needed), offered: num(params.offered) },
  TOTAL_SUPPLY: { needed: num(params.needed), offered: num(params.offered) },
  WILL_STAY_EMPTY: { places: num(params.places), capacity: num(params.capacity) },
  MINIMUMS_OVER_TOTAL: { members: num(params.members) },
  MEMBER_CANNOT_MEET: { member, label },
  NO_QUALIFIED: { post },
  STAGE_IN_PAST: {},
  NO_SHIFTS: {},
  NO_STAGES: {},
});

/** The sentence of one issue, with every value its message expects. */
export function issueText(issue: Issue, names: Names): string {
  return t(KEYS[issue.code], valuesOf(issue.params, namesIn(issue, names))[issue.code]);
}

type Where = { pathname: string; orgId: string };

/** The errors that have a fix elsewhere, in this order, with a link to it. */
const FIXES: { code: Issue['code']; key: MessageKey; to: (where: Where) => string }[] = [
  {
    code: 'NO_SHIFTS',
    key: 'periods.feasibility.toShifts',
    to: ({ pathname }) => `${pathname}?tab=shifts`,
  },
  {
    code: 'NO_STAGES',
    key: 'periods.feasibility.toStages',
    to: ({ pathname }) => `${pathname}?tab=stages`,
  },
  {
    code: 'SETTINGS_INCOMPLETE',
    key: 'periods.feasibility.toSettings',
    to: ({ orgId }) => `/o/${orgId}/admin/settings?section=swaps`,
  },
];

function FixLinks({ errors }: { errors: Issue[] }) {
  const { orgId } = useOrg();
  const { pathname } = useLocation();
  const fixes = FIXES.filter((fix) => errors.some((issue) => issue.code === fix.code));
  if (fixes.length === 0) return null;
  return (
    <div className={shared.actions}>
      {fixes.map((fix) => (
        <ButtonLink key={fix.code} to={fix.to({ pathname, orgId })}>
          {t(fix.key)}
        </ButtonLink>
      ))}
    </div>
  );
}

const TONES = {
  error: {
    title: styles.errorTitle,
    line: styles.issueError,
    key: 'periods.feasibility.errors',
    Icon: CircleAlert,
    prefix: 'e',
  },
  warning: {
    title: styles.warnTitle,
    line: styles.issueWarn,
    key: 'periods.feasibility.warnings',
    Icon: Info,
    prefix: 'w',
  },
} as const;

type Tone = keyof typeof TONES;

function IssueHeading({ tone, count }: { tone: Tone; count: number }) {
  const { title, key, Icon } = TONES[tone];
  return (
    <h2 className={[styles.issueTitle, title].join(' ')}>
      <Icon size={SIZE.icon} aria-hidden="true" />
      {t(key, { count })}
    </h2>
  );
}

type ListProps = { tone: Tone; issues: Issue[]; names: Names; children?: React.ReactNode };

function IssueList({ tone, issues, names, children }: ListProps) {
  const { line, prefix } = TONES[tone];
  if (issues.length === 0) return null;
  return (
    <>
      <IssueHeading tone={tone} count={issues.length} />
      {issues.map((issue, index) => (
        <p key={`${prefix}${String(index)}`} className={[styles.issue, line].join(' ')}>
          {issueText(issue, names)}
        </p>
      ))}
      {children}
    </>
  );
}

function Checking() {
  return (
    <Card>
      <p className={shared.muted}>{t('periods.feasibility.checking')}</p>
    </Card>
  );
}

function AllClear() {
  return (
    <p className={styles.issueTitle}>
      <CircleCheck size={SIZE.icon} aria-hidden="true" />
      {t('periods.feasibility.ok')}
    </p>
  );
}

type Props = Names & { feasibility: FeasibilityDoc | null };

export function FeasibilityTab({ feasibility, ...names }: Props): React.JSX.Element {
  if (feasibility === null) return <Checking />;
  const errors = feasibility.issues.filter((issue) => issue.severity === 'error');
  const warnings = feasibility.issues.filter((issue) => issue.severity === 'warning');
  return (
    <Card gap={14}>
      {errors.length === 0 && warnings.length === 0 && <AllClear />}
      <IssueList tone="error" issues={errors} names={names}>
        <FixLinks errors={errors} />
      </IssueList>
      <IssueList tone="warning" issues={warnings} names={names} />
    </Card>
  );
}
