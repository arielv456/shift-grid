// A card per period that matters now. A period in a
// member stage shows the stage, who completed and the staffing, with "send a reminder" and "auto-fill";
// any other published period shows the staffing and the empty shifts of the next 48 hours, each with
// "fill"; a draft shows how many of its steps are missing. Each card links to the period's page.
import {
  formatDayDate,
  homeStage,
  parseShift,
  wallClock,
  type Instant,
  type Period,
  type ShiftDoc,
} from '@shift-grid/rules';
import { ChevronLeft, Send } from 'lucide-react';
import { Link } from 'react-router';
import { Button, ButtonLink } from '../../components/Button.tsx';
import { Card, Chip } from '../../components/Card.tsx';
import { classNames } from '../../components/classNames.ts';
import { ShiftDate } from '../../components/DatedShift.tsx';
import { RuledList, RuledRow } from '../../components/RuledList.tsx';
import { ShiftHours } from '../../components/ShiftHours.tsx';
import { InlineError, Skeleton } from '../../components/States.tsx';
import { useOpen } from '../../components/useOpen.ts';
import { useCollection, type Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import { notCompleted, remindable, staffing, type Pending } from '../overview/overview.ts';
import { AutoFillLink } from '../overview/ShareActions.tsx';
import { ReminderSheet } from '../overview/PendingCard.tsx';
import { useAdminPeriod, type AdminPeriodData } from '../overview/useAdminPeriod.ts';
import { stageText } from '../periods/LiveStatus.tsx';
import { StatusChip } from '../periods/StatusChip.tsx';
import { emptySoon, isMemberStage, isRunning, missingSteps } from './dashboard.ts';
import styles from './dashboard.module.css';

type StatProps = { label: string; figure: string; isWarn?: boolean };

// The figures as one strip with a hairline between them, as on the period's page.
function Stat({ label, figure, isWarn = false }: StatProps) {
  return (
    <div className={styles.stat}>
      <span className={styles.meta}>{label}</span>
      <strong className={classNames(styles.figure, isWarn && styles.figureWarn)}>{figure}</strong>
    </div>
  );
}

const fraction = (part: number, whole: number): string => `${String(part)}/${String(whole)}`;

type HeadProps = { periodId: string; chip: React.JSX.Element; name: string };

function ToPeriod({ periodId, name }: HeadProps) {
  const { orgId } = useOrg();
  return (
    <Link
      to={`/o/${orgId}/admin/periods/${periodId}`}
      className={styles.toPeriod}
      aria-label={t('dashboard.toPeriodNamed', { name })}
    >
      <span>{t('dashboard.toPeriod')}</span>
      <ChevronLeft size={SIZE.iconSmall} aria-hidden="true" />
    </Link>
  );
}

function CardHead(props: HeadProps) {
  return (
    <div className={styles.cardHead}>
      <div className={styles.cardName}>
        {props.chip}
        <h2 className={styles.cardTitle}>{props.name}</h2>
      </div>
      <ToPeriod {...props} />
    </div>
  );
}

type OnToast = (text: string) => void;
type Pendings = { data: AdminPeriodData; pending: Pending[] };

function StageFigures({ data, pending }: Pendings) {
  const { staffed, total } = staffing(data.shifts);
  const done = data.members.length - pending.length;
  return (
    <div className={styles.stats}>
      <Stat label={t('dashboard.completed')} figure={fraction(done, data.members.length)} />
      <Stat label={t('dashboard.staffed')} figure={fraction(staffed, total)} />
    </div>
  );
}

function RemindButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <Button variant="outline" onClick={onClick}>
      <Send size={SIZE.iconMedium} aria-hidden="true" />
      <span>{t('dashboard.remind', { count })}</span>
    </Button>
  );
}

function StageActions({ data, pending, onRemind }: Pendings & { onRemind: () => void }) {
  return (
    <div className={styles.cardActions}>
      {remindable(pending).length > 0 && (
        <RemindButton count={remindable(pending).length} onClick={onRemind} />
      )}
      <AutoFillLink periodId={data.periodId} />
    </div>
  );
}

type ReminderProps = Pendings & { onToast: OnToast; onClose: () => void };

function StageReminder({ data, pending, onToast, onClose }: ReminderProps) {
  const sent = (text: string): void => {
    onClose();
    onToast(text);
  };
  return (
    <ReminderSheet data={data} pending={remindable(pending)} onClose={onClose} onSent={sent} />
  );
}

function StageBody({ data, onToast }: { data: AdminPeriodData; onToast: OnToast }) {
  const reminding = useOpen();
  const pendings = { data, pending: notCompleted(data) };
  return (
    <>
      <StageFigures {...pendings} />
      <StageActions {...pendings} onRemind={reminding.open} />
      {reminding.isOpen && (
        <StageReminder {...pendings} onToast={onToast} onClose={reminding.close} />
      )}
    </>
  );
}

const soonWhat = (shift: ShiftDoc, data: AdminPeriodData): string =>
  [nameOf(data.categories, shift.timeCategoryId), formatDayDate(shift.date)]
    .filter(Boolean)
    .join(', ');

type SoonProps = { item: Item<ShiftDoc>; data: AdminPeriodData };

function FillLink({ item, data, what }: SoonProps & { what: string }) {
  const { orgId } = useOrg();
  return (
    <ButtonLink
      to={`/o/${orgId}/admin/periods/${data.periodId}/shift/${item.id}`}
      variant="outline"
      aria-label={t('dashboard.fillNamed', { shift: what })}
    >
      {t('dashboard.fill')}
    </ButtonLink>
  );
}

// The empty shift as a dated row, its hours in the part of the day's colour.
function SoonRow({ item, data }: SoonProps) {
  const shift = item.data;
  return (
    <RuledRow partOf={shift.startLocal}>
      <ShiftDate date={shift.date} />
      <span className={styles.shiftText}>
        <strong>{nameOf(data.categories, shift.timeCategoryId)}</strong>
        <ShiftHours startLocal={shift.startLocal} endLocal={shift.endLocal} />
      </span>
      <FillLink item={item} data={data} what={soonWhat(shift, data)} />
    </RuledRow>
  );
}

function SoonList({ soon, data }: { soon: Item<ShiftDoc>[]; data: AdminPeriodData }) {
  return (
    <>
      <h3 className={styles.subTitle}>{t('dashboard.soon', { count: soon.length })}</h3>
      <RuledList>
        {soon.map((item) => (
          <SoonRow key={item.id} item={item} data={data} />
        ))}
      </RuledList>
    </>
  );
}

function StaffingBody({ data, now }: { data: AdminPeriodData; now: Instant }) {
  const { staffed, total, open } = staffing(data.shifts);
  const { soon, later } = emptySoon(data.shifts, now);
  return (
    <>
      <div className={styles.stats}>
        <Stat label={t('dashboard.staffed')} figure={fraction(staffed, total)} />
        <Stat label={t('overview.open')} figure={String(open.length)} isWarn={open.length > 0} />
      </div>
      {soon.length > 0 && <SoonList soon={soon} data={data} />}
      {later > 0 && <p className={styles.meta}>{t('dashboard.later', { count: later })}</p>}
    </>
  );
}

type LiveProps = { item: Item<Period>; now: Instant; onToast: OnToast };
type Stage = ReturnType<typeof homeStage>;

function LiveChip({ item, now }: LiveProps) {
  const { org } = useOrg();
  if (!isRunning(item.data, wallClock(now, org.timezone).date)) {
    return <StatusChip status={item.data.status} />;
  }
  return <Chip tone="ok">{t('dashboard.activeNow')}</Chip>;
}

/** The period's own subscription to its data, shared with its page. */
function LiveBody({ item, now, onToast, stage }: LiveProps & { stage: Stage }) {
  const loaded = useAdminPeriod(item.id, now, true);
  if (loaded.status === 'loading') return <Skeleton label={t('state.loading')} />;
  if (loaded.status === 'error') return <InlineError>{t('state.errorText')}</InlineError>;
  if (loaded.data === null) return null;
  if (isMemberStage(stage)) return <StageBody data={loaded.data} onToast={onToast} />;
  return <StaffingBody data={loaded.data} now={now} />;
}

/** A published period's card. */
export function LivePeriodCard(props: LiveProps): React.JSX.Element {
  const { item, now } = props;
  const { org } = useOrg();
  const stage = homeStage(item.data, org.timezone, now);
  return (
    <Card gap={12}>
      <CardHead periodId={item.id} chip={<LiveChip {...props} />} name={item.data.name} />
      {stage.kind !== 'none' && (
        <p className={styles.meta}>{stageText(stage, false, org.timezone)}</p>
      )}
      <LiveBody {...props} stage={stage} />
    </Card>
  );
}

const draftText = (missing: number): string =>
  missing === 0 ? t('dashboard.draftReady') : t('dashboard.draftMissing', { count: missing });

/** A draft's card: how many of its four steps still miss something. */
export function DraftCard({ item }: { item: Item<Period> }): React.JSX.Element {
  const { orgId } = useOrg();
  const shifts = useCollection(`orgs/${orgId}/periods/${item.id}/shifts`, parseShift);
  const missing = shifts.status === 'ready' ? missingSteps(item.data, shifts.data.length) : null;
  return (
    <Card gap={12}>
      <CardHead periodId={item.id} chip={<StatusChip status="draft" />} name={item.data.name} />
      {missing !== null && <p className={styles.meta}>{draftText(missing)}</p>}
    </Card>
  );
}
