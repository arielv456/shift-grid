// The admin dashboard "Snapshot": what the admin
// tab and the first admin menu item open. Most urgent first: what waits for an answer, then a card per
// period that matters now, the "complete the settings" card while the cancel cutoff is unset, and on a
// phone the admin sections as rows. Names of members not complete appear only to admins.
import { parseCategory, parseMember, type MemberDoc, type Period } from '@shift-grid/rules';
import { where } from 'firebase/firestore';
import { CalendarDays, ChevronLeft, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { ButtonLink } from '../../components/Button.tsx';
import { Card, Toast } from '../../components/Card.tsx';
import { EmptyState, Notice } from '../../components/States.tsx';
import { useToast } from '../../components/useToast.ts';
import { readyParts, useCollection, type Item, type Loaded } from '../../data/useFirestore.ts';
import { useNow } from '../../data/useNow.ts';
import { usePeriods } from '../../data/usePeriods.ts';
import { t } from '../../i18n/index.ts';
import { SECTION_ROWS } from '../../org/adminSections.tsx';
import { useAdminWaiting } from '../../org/adminWaiting.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import { SIZE } from '../../theme/tokens.ts';
import { periodsThatMatter } from './dashboard.ts';
import styles from './dashboard.module.css';
import { DraftCard, LivePeriodCard } from './PeriodCards.tsx';
import sections from './sections.module.css';
import { WaitingCard } from './WaitingCard.tsx';

type SectionItem = (typeof SECTION_ROWS)[number];

/** The row reads as the name and then what it holds, the same words a sighted reader sees. */
function SectionRow({ item }: { item: SectionItem }) {
  const { orgId } = useOrg();
  return (
    <Link to={`/o/${orgId}/admin/${item.path}`} className={sections.row}>
      <span className={sections.words}>
        <span className={sections.name}>{t(`nav.${item.key}`)}</span>{' '}
        <span className={sections.text}>{t(`adminHome.${item.key}`)}</span>
      </span>
      <ChevronLeft className={sections.chevron} size={SIZE.icon} aria-hidden="true" />
    </Link>
  );
}

function SectionRows(): React.JSX.Element {
  return (
    <div className={sections.sections}>
      <Card gap={4}>
        <ul className={sections.list}>
          {SECTION_ROWS.map((item) => (
            <li key={item.key}>
              <SectionRow item={item} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function GuideLink() {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}/admin/periods/start`} variant="primary">
      <Sparkles size={SIZE.icon} aria-hidden="true" />
      <span>{t('periods.empty.guide')}</span>
    </ButtonLink>
  );
}

function NoPeriod(): React.JSX.Element {
  return (
    <EmptyState
      icon={<CalendarDays size={SIZE.iconState} aria-hidden="true" />}
      title={t('periods.empty.title')}
      text={t('periods.empty.text')}
      action={<GuideLink />}
    />
  );
}

type OnToast = (text: string) => void;

function useMatter(periods: Item<Period>[]) {
  const { org } = useOrg();
  const now = useNow();
  return { now, ...periodsThatMatter(periods, org.timezone, now) };
}

function PeriodList({ periods, onToast }: { periods: Item<Period>[]; onToast: OnToast }) {
  const { now, live, drafts } = useMatter(periods);
  if (periods.length === 0) return <NoPeriod />;
  return (
    <div className={styles.periods}>
      {live.map((item) => (
        <LivePeriodCard key={item.id} item={item} now={now} onToast={onToast} />
      ))}
      {drafts.map((item) => (
        <DraftCard key={item.id} item={item} />
      ))}
    </div>
  );
}

/** Before the first period the guide asks for the self-cancel rule itself. */
function SettingsNotice({ hasPeriods }: { hasPeriods: boolean }) {
  const { orgId, org } = useOrg();
  if (!hasPeriods || org.settings.selfCancelCutoffHours !== null) return null;
  return (
    <Notice
      title={t('settings.incomplete.title')}
      text={t('settings.incomplete.text')}
      action={
        <ButtonLink to={`/o/${orgId}/admin/settings?section=swaps`} variant="compact">
          {t('settings.incomplete.open')}
        </ButtonLink>
      }
    />
  );
}

const ACTIVE = [where('status', '==', 'active')];
const LOADING: Loaded<never> = { status: 'loading' };

function useDashboardData() {
  const { orgId } = useOrg();
  const waiting = useAdminWaiting();
  const periods = usePeriods(orgId);
  // Names for the swaps waiting for an answer; the same query as the period data's member list.
  const members = useCollection(`orgs/${orgId}/members`, parseMember, ACTIVE, 'active');
  const categories = useCollection(`orgs/${orgId}/categories`, parseCategory);
  return readyParts({ waiting: waiting ?? LOADING, periods, members, categories });
}

type DashboardData = Exclude<ReturnType<typeof useDashboardData>, 'loading' | 'error'>;

const namesOf = (members: Item<MemberDoc>[]): Map<string, string> =>
  new Map(members.map((item) => [item.id, item.data.displayName]));

function DashboardBody({ data, onToast }: { data: DashboardData; onToast: OnToast }) {
  return (
    <div className={styles.page}>
      <WaitingCard
        waiting={data.waiting}
        names={namesOf(data.members)}
        categories={data.categories}
        onToast={onToast}
      />
      <PeriodList periods={data.periods} onToast={onToast} />
      <SettingsNotice hasPeriods={data.periods.length > 0} />
      <SectionRows />
    </div>
  );
}

export function DashboardScreen(): React.JSX.Element {
  const [toast, showToast] = useToast();
  const data = useDashboardData();
  return (
    <OrgScreen
      title={t('dashboard.title')}
      isAdminScreen
      status={typeof data === 'string' ? data : 'ready'}
      toast={toast && <Toast>{toast}</Toast>}
    >
      {typeof data !== 'string' && <DashboardBody data={data} onToast={showToast} />}
    </OrgScreen>
  );
}
