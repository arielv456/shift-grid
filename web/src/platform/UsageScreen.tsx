// The super-admin's usage screen: numbers only, per
// org and in total. The nightly snapshots (`platform/stats/daily`, super-admin only) give the trends and
// most numbers; the org list and join requests are live from `listOrgs`, emails today from the counter.
import {
  addDays,
  formatInstantDate,
  parseEmailDaily,
  parseUsageDaily,
  wallClock,
  type UsageDaily,
} from '@shift-grid/rules';
import type { User } from 'firebase/auth';
import { documentId, where } from 'firebase/firestore';
import { ChartColumn } from 'lucide-react';
import { ErrorPanel } from '../api/ErrorLine.tsx';
import { EmptyState, Skeleton } from '../components/States.tsx';
import { useCollection, useDocument, type Item } from '../data/useFirestore.ts';
import { useNow } from '../data/useNow.ts';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import { OrgUsage } from './OrgUsage.tsx';
import { useOrgList } from './platformNav.tsx';
import { PlatformShell } from './PlatformShell.tsx';
import styles from './usage.module.css';
import { Operations, ProductUse } from './UsageCards.tsx';
import { ActiveChart, CHART_DAYS, NONE, SNAPSHOT_ZONE, Stat } from './UsageParts.tsx';
import { activeSeries, latest, orgRows, orgTotals, type LiveOrg } from './usageView.ts';

type Totals = UsageDaily['totals'];
const MEMBER_KEYS = ['members', 'active7', 'active30'] as const;
type Figure = { value: string; sub?: string };

function memberFigures(totals: Totals): Record<(typeof MEMBER_KEYS)[number], Figure> {
  const withAccount = totals.membersWithAccount;
  const noLogin = totals.membersNoLogin;
  return {
    members: {
      value: String(withAccount + noLogin),
      sub: t('usage.membersSub', { withAccount, noLogin }),
    },
    active7: { value: String(totals.active7), sub: t('usage.ofAccounts', { count: withAccount }) },
    active30: { value: String(totals.active30) },
  };
}

function MemberStats({ totals }: { totals: Totals | undefined }): React.JSX.Element {
  const figures = totals ? memberFigures(totals) : null;
  return (
    <>
      {MEMBER_KEYS.map((key) => (
        <Stat
          key={key}
          label={t(`usage.${key}`)}
          value={figures?.[key].value ?? NONE}
          sub={figures?.[key].sub}
        />
      ))}
    </>
  );
}

function Totals(props: { orgs: LiveOrg[]; snapshot: UsageDaily | null }): React.JSX.Element {
  const orgs = orgTotals(props.orgs);
  return (
    <div className={styles.stats}>
      <Stat
        label={t('usage.orgs')}
        value={String(orgs.total)}
        sub={t('usage.orgsSub', { active: orgs.active, waiting: orgs.waiting })}
      />
      <MemberStats totals={props.snapshot?.totals} />
    </div>
  );
}

function Intro({ snapshot }: { snapshot: UsageDaily | null }): React.JSX.Element {
  return (
    <p className={styles.label}>
      {snapshot
        ? t('usage.intro', {
            date: formatInstantDate(snapshot.computedAt, SNAPSHOT_ZONE),
            time: wallClock(snapshot.computedAt, SNAPSHOT_ZONE).time,
          })
        : t('usage.introNoSnapshot')}
    </p>
  );
}

function NoSnapshot(): React.JSX.Element {
  return (
    <EmptyState
      icon={<ChartColumn size={SIZE.iconState} aria-hidden="true" />}
      title={t('usage.empty.title')}
      text={t('usage.empty.text')}
    />
  );
}

type ContentProps = { orgs: LiveOrg[]; items: Item<UsageDaily>[]; sent: number };

function Content({ orgs, items, sent }: ContentProps): React.JSX.Element {
  const snapshots = items.map((item) => item.data);
  const snapshot = latest(snapshots);
  return (
    <>
      <Intro snapshot={snapshot} />
      <Totals orgs={orgs} snapshot={snapshot} />
      {snapshot === null && <NoSnapshot />}
      {snapshot && <ActiveChart series={activeSeries(snapshots)} />}
      <OrgUsage rows={orgRows(orgs, snapshot)} />
      <Columns snapshot={snapshot} sent={sent} />
    </>
  );
}

function Columns({ snapshot, sent }: { snapshot: UsageDaily | null; sent: number }) {
  return (
    <div className={styles.columns}>
      {snapshot && <ProductUse snapshot={snapshot} />}
      <Operations snapshot={snapshot} emailsToday={sent} />
    </div>
  );
}

function useUsage() {
  const today = wallClock(useNow(), 'UTC').date;
  const since = addDays(today, -CHART_DAYS);
  const orgs = useOrgList();
  const snapshots = useCollection(
    'platform/stats/daily',
    parseUsageDaily,
    [where(documentId(), '>=', since)],
    since,
  );
  const emails = useDocument(`platform/counters/emailDaily/${today}`, parseEmailDaily);
  return { orgs, snapshots, emails };
}

type Usage = ReturnType<typeof useUsage>;

function failureOf({ orgs, snapshots, emails }: Usage): string | null {
  return (
    (orgs.data && !orgs.data.ok ? orgs.data.code : null) ??
    (snapshots.status === 'error' ? snapshots.code : null) ??
    (emails.status === 'error' ? emails.code : null) ??
    (orgs.isError ? 'internal' : null)
  );
}

const sentToday = (emails: Usage['emails']): number =>
  emails.status === 'ready' ? (emails.data?.sent ?? 0) : 0;

function reload(): void {
  window.location.reload();
}

function UsageBody({ usage }: { usage: Usage }): React.JSX.Element | null {
  const { orgs, snapshots, emails } = usage;
  const failure = failureOf(usage);
  if (failure !== null) return <ErrorPanel code={failure} onRetry={reload} />;
  const isLoading = orgs.isPending || snapshots.status === 'loading' || emails.status === 'loading';
  if (isLoading) return <Skeleton label={t('state.loading')} />;
  if (!orgs.data?.ok || snapshots.status !== 'ready') return null;
  return <Content orgs={orgs.data.orgs} items={snapshots.data} sent={sentToday(emails)} />;
}

export function UsageScreen({ user }: { user: User }): React.JSX.Element {
  const usage = useUsage();
  return (
    <PlatformShell user={user} title={t('usage.title')}>
      <UsageBody usage={usage} />
    </PlatformShell>
  );
}
