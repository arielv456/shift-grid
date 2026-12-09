// The parts of the status card at the top of "my shifts" (design: M02-Home): the open-stage card
// (headline, counter, progress bar, quota list, the button for what is missing), the quota list on
// its own, and the one-sentence card of a stage with nothing to pick. A minimum no open shift can meet is
// not asked for.
import {
  effectiveRules,
  memberStatus,
  TOTAL_RULE_ID,
  type HomeStage,
  type Limit,
  type MemberStatus,
  type RuleSet,
} from '@shift-grid/rules';
import { Button, ButtonLink } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { useOpen } from '../components/useOpen.ts';
import { useNow } from '../data/useNow.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { HeadlineIcon } from './HeadlineIcon.tsx';
import styles from './member.module.css';
import { reachOf, type Reach } from './reach.ts';
import { dayAndTime } from './shiftText.ts';
import { TimeLine } from './TimeLine.tsx';
import type { MemberPeriodData } from './useMemberPeriod.ts';

export type OpenStage = Extract<HomeStage, { kind: 'open' }>;

/** The first quota still missing, and its label. */
function missingQuota(status: MemberStatus, rules: RuleSet) {
  const quota = status.missing.find((item) => item.ruleId !== TOTAL_RULE_ID);
  const label = rules.quotas.find((item) => item.id === quota?.ruleId)?.label;
  return { quota, label };
}

function headline({ asked: status, isNothingLeft }: Reach, rules: RuleSet, cap: number | null) {
  if (cap !== null) return t('home.headline.cap', { cap });
  if (isNothingLeft) return t('home.headline.full');
  if (status.count === 0) return t('home.headline.none');
  const { quota, label } = missingQuota(status, rules);
  if (quota && label !== undefined) {
    return t('home.headline.quota', { count: quota.deficit, label });
  }
  const total = status.missing.find((item) => item.ruleId === TOTAL_RULE_ID);
  if (total) return t('home.headline.total', { count: total.deficit });
  return t('home.headline.complete');
}

function ruleText({ min, max }: Limit): string {
  if (min !== null && min > 0 && min === max) return t('home.rule.exact', { count: min });
  if (min !== null && min > 0 && max !== null) return t('home.rule.range', { min, max });
  if (min !== null && min > 0) return t('home.rule.required', { min });
  if (max !== null) return t('home.rule.optional', { max });
  return t('home.rule.free');
}

type Row = { id: string; label: string; limit: Limit; count: number };

type Mark = 'missing' | 'met' | 'info' | 'stuck';

const isRequired = (row: Row): boolean => row.limit.min !== null && row.limit.min > 0;

function markOf(row: Row, stuck: readonly string[]): Mark {
  if (!isRequired(row)) return 'info';
  if (row.count >= (row.limit.min ?? 0)) return 'met';
  return stuck.includes(row.id) ? 'stuck' : 'missing';
}

/**
 * Only what is missing is flagged, in words; met, not required and nothing left leave
 * nothing for the member to do, so their word is for a screen reader only.
 */
function MarkFlag({ mark }: { mark: Mark }) {
  const className = mark === 'missing' ? styles.flag : styles.srOnly;
  return <span className={className}>{t(`home.mark.${mark}`)}</span>;
}

function valueText({ limit, count }: Row): string {
  return limit.max === null
    ? t('home.value.picked', { count })
    : t('home.value.ofMax', { count, max: limit.max });
}

/** One line of the quota list: the rule's name and its flag, the rule, and the count. */
function QuotaRow({ row, stuck }: { row: Row; stuck: readonly string[] }): React.JSX.Element {
  return (
    <li className={styles.check}>
      <span className={styles.checkText}>
        <span className={styles.checkLabel}>
          {row.label}
          <MarkFlag mark={markOf(row, stuck)} />
        </span>
        <span className={styles.secondary}>{ruleText(row.limit)}</span>
      </span>
      <span className={styles.value}>{valueText(row)}</span>
    </li>
  );
}

const quotaRow = (quota: RuleSet['quotas'][number], status: MemberStatus): Row => ({
  id: quota.id,
  label: quota.label,
  limit: { min: quota.min, max: quota.max },
  count: status.byQuota.find((item) => item.ruleId === quota.id)?.count ?? 0,
});

function rows(effective: RuleSet, status: MemberStatus): Row[] {
  const quotas = effective.quotas.map((quota) => quotaRow(quota, status));
  const total = {
    id: TOTAL_RULE_ID,
    label: t('home.total'),
    limit: effective.total,
    count: status.count,
  };
  // As in the design: the required quotas, the total, then the rest.
  return [...quotas.filter(isRequired), total, ...quotas.filter((row) => !isRequired(row))];
}

type QuotaListProps = { data: MemberPeriodData; stuck?: readonly string[] };

/** The quota list alone, as the turn card shows it. */
export function QuotaList({ data, stuck = [] }: QuotaListProps): React.JSX.Element {
  const effective = effectiveRules(data.period.rules, data.override);
  const status = memberStatus(effective, data.held);
  return (
    <ul className={styles.checks}>
      {rows(effective, status).map((row) => (
        <QuotaRow key={row.id} row={row} stuck={stuck} />
      ))}
    </ul>
  );
}

/** What the open-stage card is drawn from. */
type Facts = {
  data: MemberPeriodData;
  stage: OpenStage;
  effective: RuleSet;
  status: MemberStatus;
  reach: Reach;
  /** The shifts the member picked in this stage, against its cap. */
  fromStage: number;
};

function useFacts(data: MemberPeriodData, stage: OpenStage): Facts {
  const { memberId } = useOrg().membership;
  const now = useNow();
  const effective = effectiveRules(data.period.rules, data.override);
  const status = memberStatus(effective, data.held);
  const reach = reachOf({ data, effective, status, memberId, now });
  const fromStage = data.held.filter((held) => held.stageId === stage.stageId).length;
  return { data, stage, effective, status, reach, fromStage };
}

type OpenProps = { data: MemberPeriodData; stage: OpenStage };

export function OpenCard({ data, stage }: OpenProps): React.JSX.Element {
  const facts = useFacts(data, stage);
  const isCapReached = stage.cap !== null && facts.fromStage >= stage.cap;
  const isAsking = facts.reach.asked.missing.length > 0;
  return (
    <Card gap={14}>
      <Headline facts={facts} />
      <CapLine facts={facts} />
      <Progress facts={facts} />
      <Quotas facts={facts} />
      {isAsking && !isCapReached && <MissingButton facts={facts} />}
      <OpenTimeLine facts={facts} />
    </Card>
  );
}

/** Once every minimum is met the list says nothing new, so it folds behind a toggle. */
function Quotas({ facts }: { facts: Facts }) {
  const shown = useOpen();
  const list = <QuotaList data={facts.data} stuck={facts.reach.stuck} />;
  if (!facts.status.complete) return list;
  const toggle = shown.isOpen ? shown.close : shown.open;
  return (
    <>
      <Button variant="compact" aria-expanded={shown.isOpen} onClick={toggle}>
        {t(shown.isOpen ? 'home.quotasHide' : 'home.quotasShow')}
      </Button>
      {shown.isOpen && list}
    </>
  );
}

function Headline({ facts }: { facts: Facts }) {
  const { status, effective, reach } = facts;
  return (
    <>
      <div className={styles.headlineRow}>
        <HeadlineIcon isComplete={status.complete} />
        <h2 className={styles.headline}>{headline(reach, effective, facts.stage.cap)}</h2>
        <Counter count={status.count} max={effective.total.max} />
      </div>
      {reach.isNothingLeft && <p className={styles.secondary}>{t('home.fullText')}</p>}
    </>
  );
}

function Counter({ count, max }: { count: number; max: number | null }) {
  return (
    <>
      <span className={styles.count} aria-hidden="true">
        {count}
        {max !== null && <span className={styles.countMax}>{`/${String(max)}`}</span>}
      </span>
      {/* A label on a plain span is ignored by many screen readers, and "1/2" can be read as a date. */}
      <span className={styles.srOnly}>{t('home.counter', { count, max: max ?? 0 })}</span>
    </>
  );
}

/** A capped stage: how many of the cap are picked, and when the next open stage starts. */
function CapLine({ facts }: { facts: Facts }) {
  const { org } = useOrg();
  const { stage } = facts;
  if (stage.cap === null) return null;
  const next = facts.data.period.stages.find(
    (item) => item.method === 'open' && item.startsAt >= stage.endsAt,
  );
  const capText = t('home.capText', { picked: facts.fromStage, cap: stage.cap });
  const nextText = next ? t('home.capNext', dayAndTime(next.startsAt, org.timezone)) : '';
  return <p className={styles.secondary}>{[capText, nextText].join(' ')}</p>;
}

function Progress({ facts }: { facts: Facts }) {
  const { total } = facts.effective;
  const goal = total.max ?? total.min;
  if (goal === null || goal <= 0) return null;
  const percent = Math.min(100, (facts.status.count / goal) * 100);
  return (
    <div className={styles.progress} aria-hidden="true">
      <div className={styles.progressBar} style={{ inlineSize: `${String(percent)}%` }} />
    </div>
  );
}

/** The button for what is missing: the board filtered to the missing quota, or to what is available. */
function MissingButton({ facts }: { facts: Facts }) {
  const { orgId } = useOrg();
  const { quota, label } = missingQuota(facts.reach.asked, facts.effective);
  const filter = quota ? quota.ruleId : 'available';
  return (
    <ButtonLink to={`/o/${orgId}/board?filter=${filter}`} variant="primary" fullWidth>
      {label === undefined ? t('home.cta') : t('home.ctaQuota', { label })}
    </ButtonLink>
  );
}

function OpenTimeLine({ facts }: { facts: Facts }) {
  const { org } = useOrg();
  const ends = dayAndTime(facts.stage.endsAt, org.timezone);
  if (facts.status.complete) return <TimeLine>{t('home.canChange', ends)}</TimeLine>;
  const isCapped = facts.stage.cap !== null;
  return <TimeLine>{isCapped ? t('home.stageCloses', ends) : t('home.closes', ends)}</TimeLine>;
}

/** A stage with nothing to pick: a title and, when there is one, a line under it. */
export function TextCard({ title, text }: { title: string; text?: string }): React.JSX.Element {
  return (
    <Card>
      <h2 className={styles.headline}>{title}</h2>
      {text && <p className={styles.secondary}>{text}</p>}
    </Card>
  );
}
