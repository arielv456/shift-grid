// A published period's live status (design: A01-Overview default state): the
// stage, staffed and empty shifts, who completed, feasibility,
// the week board, "not completed yet" with a reminder (admins only), the kept exceptions, auto-fill
// (empty shifts only), and sharing and printing.
import {
  homeStage,
  wallClock,
  type HomeStage,
  type Instant,
  type LocalDate,
} from '@shift-grid/rules';
import { useState } from 'react';
import { Chip } from '../../components/Card.tsx';
import { Notice } from '../../components/States.tsx';
import { LIST_LIMIT } from '../../data/useFirestore.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { dayAndTime, nameOf } from '../../member/shiftText.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { ExceptionsCard } from '../overview/ExceptionsCard.tsx';
import { OverviewBoard } from '../overview/OverviewBoard.tsx';
import {
  keptExceptions,
  mostOpenCategory,
  notCompleted,
  staffing,
  weekOf,
  weekStarts,
} from '../overview/overview.ts';
import styles from '../overview/overview.module.css';
import { PendingCard } from '../overview/PendingCard.tsx';
import { ShareActions } from '../overview/ShareActions.tsx';
import type { AdminPeriodData } from '../overview/useAdminPeriod.ts';
import { FeasibilityState } from './LiveFeasibility.tsx';
import { ByScreen } from '../../components/ByScreen.tsx';
import { PeriodActions, SummaryCard } from './LiveSummary.tsx';

const STAGE_KEYS: Record<HomeStage['kind'], MessageKey> = {
  none: 'overview.stage.none',
  before: 'overview.stage.before',
  open: 'overview.stage.open',
  rounds: 'overview.stage.rounds',
  preferences: 'overview.stage.preferences',
  assigning: 'overview.stage.assigning',
  closed: 'overview.stage.closed',
};

/** The moment a stage's sentence names: when picking opens, or when this stage ends. */
const stageTime = (stage: HomeStage): Instant | null =>
  stage.kind === 'before' ? stage.opensAt : 'endsAt' in stage ? stage.endsAt : null;

export function stageText(stage: HomeStage, isDraft: boolean, timeZone: string): string {
  if (isDraft) return t('overview.stage.draft');
  const at = stageTime(stage);
  const key = STAGE_KEYS[stage.kind];
  return at === null ? t(key) : t(key, dayAndTime(at, timeZone));
}

// The figures as one strip with hairlines between them, not a card each; figures in the display face.
function FeasibilityStat({ data }: { data: AdminPeriodData }): React.JSX.Element {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{t('overview.feasibility')}</span>
      <FeasibilityState data={data} />
    </div>
  );
}

type Fraction = { label: string; part: number; whole: number };

/** "part/whole": staffed shifts, members who completed. */
function FractionStat({ label, part, whole }: Fraction) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <strong className={styles.figure}>{`${String(part)}/${String(whole)}`}</strong>
    </div>
  );
}

type Open = ReturnType<typeof staffing>['open'];
type Most = NonNullable<ReturnType<typeof mostOpenCategory>>;

const mostOpenText = (most: Most, data: AdminPeriodData): string =>
  t('overview.openOf', { count: most.count, category: nameOf(data.categories, most.categoryId) });

function OpenStat({ open, data }: { open: Open; data: AdminPeriodData }) {
  const most = mostOpenCategory(open);
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{t('overview.open')}</span>
      <strong className={`${styles.figure ?? ''} ${styles.figureWarn ?? ''}`}>{open.length}</strong>
      {most && <span className={styles.statLabel}>{mostOpenText(most, data)}</span>}
    </div>
  );
}

function Stats({ data }: { data: AdminPeriodData }): React.JSX.Element {
  const { staffed, total, open } = staffing(data.shifts);
  const done = data.members.length - notCompleted(data).length;
  return (
    <div className={styles.stats}>
      <FractionStat label={t('overview.staffed')} part={staffed} whole={total} />
      <OpenStat open={open} data={data} />
      <FractionStat label={t('overview.completed')} part={done} whole={data.members.length} />
      <FeasibilityStat data={data} />
    </div>
  );
}

type Props = { data: AdminPeriodData; now: Instant; showToast: (text: string) => void };

/** The week the board shows: the one chosen for this period, else this week, else the first. */
function useBoardWeek(data: AdminPeriodData, now: Instant) {
  const { org } = useOrg();
  const weeks = weekStarts(data.period.startDate, data.period.endDate);
  const today: LocalDate = wallClock(now, org.timezone).date;
  const [chosenWeek, setChosenWeek] = useState<{ periodId: string; week: LocalDate } | null>(null);
  const week =
    chosenWeek?.periodId === data.periodId
      ? chosenWeek.week
      : (weekOf(weeks, today) ?? data.period.startDate);
  const onWeek = (next: LocalDate): void => {
    setChosenWeek({ periodId: data.periodId, week: next });
  };
  return { weeks, week, onWeek };
}

function StageChip({ data, now }: Omit<Props, 'showToast'>) {
  const { org } = useOrg();
  const isDraft = data.period.status === 'draft';
  const stage = homeStage(data.period, org.timezone, now);
  return (
    <Chip tone={stage.kind === 'open' && !isDraft ? 'ok' : 'neutral'} large>
      {stageText(stage, isDraft, org.timezone)}
    </Chip>
  );
}

function StageRow({ data, now, showToast }: Props) {
  return (
    <div className={styles.stageRow}>
      <StageChip data={data} now={now} />
      <ByScreen
        desktop={<ShareActions data={data} onToast={showToast} />}
        phone={<PeriodActions data={data} onToast={showToast} />}
      />
    </div>
  );
}

function Truncated() {
  return (
    <Notice
      title={t('overview.truncatedTitle')}
      text={t('overview.truncated', { max: LIST_LIMIT })}
    />
  );
}

function BoardColumns({ data, now, showToast }: Props) {
  const board = useBoardWeek(data, now);
  return (
    <div className={styles.columns}>
      <OverviewBoard data={data} {...board} />
      <PendingCard data={data} pending={notCompleted(data)} onToast={showToast} />
    </div>
  );
}

/**
 * The live status of a scheduled or active period, at the top of its page (formerly the overview,
 *): stage, the four figures, the week board, who hasn't completed (admins only) and the kept
 * exceptions. The page around it draws the title and the steps.
 */
export function LiveStatus(props: Props): React.JSX.Element {
  const { data } = props;
  const exceptions = keptExceptions(data);
  return (
    <div className={styles.page}>
      <StageRow {...props} />
      {data.isTruncated && <Truncated />}
      <ByScreen desktop={<Stats data={data} />} phone={<SummaryCard data={data} />} />
      <BoardColumns {...props} />
      {exceptions.length > 0 && <ExceptionsCard data={data} items={exceptions} />}
    </div>
  );
}
