// Marking preferences (design: M04-Preferences), while the period's current stage is `preferences`:
// the member's shifts by day — a list on a phone, seven columns on a desktop — each with "prefer" / "can" /
// "cannot". Shifts of posts the member isn't qualified for are hidden. Every tap saves at once; a mark that
// was not saved goes back and says why. Too many `cannot` marks warn, never block.
import { formatDayDate, homeStage, type PreferencesDoc } from '@shift-grid/rules';
import { CalendarClock } from 'lucide-react';
import { ButtonLink } from '../components/Button.tsx';
import { EmptyState } from '../components/States.tsx';
import { useCanAct } from '../data/useCanAct.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { OrgScreen } from '../org/OrgScreen.tsx';
import { SIZE } from '../theme/tokens.ts';
import styles from './member.module.css';
import { MemberPeriodGate, useMemberShell } from './MemberPeriodLayout.tsx';
import { NoPeriod, periodContext } from './NoPeriod.tsx';
import { rosterOf } from '../components/roster/roster.ts';
import { PreferenceRoster } from './PreferenceRoster.tsx';
import { PreferenceShift } from './PreferenceShift.tsx';
import { Summary, type SummaryProps } from './PreferenceSummary.tsx';
import { groupByDay, type DayGroup } from './preferences.ts';
import { hasSeveralPosts } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import { useMarking } from './useMarking.ts';
import { usePreferencesDoc, type PreferenceSaver } from './usePreferences.ts';

const TITLE = 'preferences.title';

/** The board's roster sheet when the shifts fit one, otherwise the list by day. */
function Days(props: SummaryProps): React.JSX.Element {
  const { items, saver } = props.marking;
  const rows = items.map((item) => ({ item }));
  const roster = rosterOf(rows, rows);
  if (roster === null) return <DayList {...props} />;
  const isDisabled = !props.isOnline;
  return (
    <PreferenceRoster roster={roster} data={props.data} saver={saver} isDisabled={isDisabled} />
  );
}

/** The shifts by day: a list on a phone, seven columns on a desktop. */
function DayList({ data, marking, isOnline }: SummaryProps): React.JSX.Element {
  const { items, saver } = marking;
  const isPostShown = hasSeveralPosts(items);
  const shared = { data, saver, isDisabled: !isOnline, isPostShown };
  return (
    <div className={styles.days}>
      {groupByDay(items).map((group) => (
        <PreferenceDay key={group.date} group={group} {...shared} />
      ))}
    </div>
  );
}

type DayProps = {
  group: DayGroup;
  data: MemberPeriodData;
  saver: PreferenceSaver;
  isDisabled: boolean;
  isPostShown: boolean;
};

function PreferenceDay({ group, ...shift }: DayProps): React.JSX.Element {
  const id = `pref-day-${group.date}`;
  return (
    <section className={styles.day} aria-labelledby={id}>
      <h2 id={id} className={styles.dayTitle}>
        {formatDayDate(group.date)}
      </h2>
      {group.items.map((item) => (
        <PreferenceShift key={item.id} item={item} {...shift} />
      ))}
    </section>
  );
}

function NothingToMark(): React.JSX.Element {
  return (
    <EmptyState
      icon={<CalendarClock size={SIZE.iconState} aria-hidden="true" />}
      title={t('preferences.empty.title')}
      text={t('preferences.empty.text')}
    />
  );
}

type MarkingProps = { data: MemberPeriodData; doc: PreferencesDoc | null; endsAt: number };

function MarkingScreen({ data, doc, endsAt }: MarkingProps): React.JSX.Element {
  const isOnline = useCanAct();
  const { shell, showToast } = useMemberShell(t(TITLE), data);
  const marking = useMarking(data, doc, showToast);
  const body = { data, marking, endsAt, isOnline };
  return (
    <OrgScreen {...shell}>
      {marking.items.length === 0 ? <NothingToMark /> : <MarkingBody {...body} />}
    </OrgScreen>
  );
}

function MarkingBody(props: SummaryProps): React.JSX.Element {
  return (
    <>
      <Summary {...props} />
      <Days {...props} />
    </>
  );
}

/** Outside a preferences stage: what this screen is for, and the way back home. */
function NotOpen({ data }: { data: MemberPeriodData }): React.JSX.Element {
  const { org } = useOrg();
  return (
    <OrgScreen title={t(TITLE)} context={periodContext(org.name, data.period.name)}>
      <EmptyState
        icon={<CalendarClock size={SIZE.iconState} aria-hidden="true" />}
        title={t('preferences.closed.title')}
        text={t('preferences.closed.text')}
        action={<HomeLink />}
      />
    </OrgScreen>
  );
}

function HomeLink(): React.JSX.Element {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}`} variant="secondary">
      {t('preferences.closed.home')}
    </ButtonLink>
  );
}

function Preferences({ data, endsAt }: { data: MemberPeriodData; endsAt: number }) {
  const loaded = usePreferencesDoc(data.periodId);
  if (loaded.status !== 'ready') return <OrgScreen title={t(TITLE)} status={loaded.status} />;
  return <MarkingScreen data={data} doc={loaded.data} endsAt={endsAt} />;
}

function PreferencesFor({ data, now }: { data: MemberPeriodData; now: number }) {
  const { org } = useOrg();
  // The same stage the home card reads, so the two always agree.
  const stage = homeStage(data.period, org.timezone, now);
  if (stage.kind !== 'preferences') return <NotOpen data={data} />;
  return <Preferences data={data} endsAt={stage.endsAt} />;
}

const preferencesPage = (data: MemberPeriodData, now: number): React.JSX.Element => (
  <PreferencesFor data={data} now={now} />
);

export function PreferencesScreen(): React.JSX.Element {
  const noPeriod = <NoPeriod title={t(TITLE)} screen="preferences" />;
  return <MemberPeriodGate title={t(TITLE)} noPeriod={noPeriod} page={preferencesPage} />;
}
