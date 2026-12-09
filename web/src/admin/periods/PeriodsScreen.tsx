// The periods list, for admins (design: A08-Periods): newest first, each with its status, how many
// places are taken, and whether it recurs. "New period" opens a sheet that creates a draft and goes
// straight to its editor. With no periods yet the screen offers the first-period guide, and while
// the org lacks recurring shifts or the self-cancel rule it lists what is left.
import { parseShift, parseShiftType, type Period, type ShiftType } from '@shift-grid/rules';
import { CalendarDays, ChevronLeft, Plus, RefreshCw, Sparkles } from 'lucide-react';
import { Link } from 'react-router';
import { Button, ButtonLink } from '../../components/Button.tsx';
import { Card, Chip } from '../../components/Card.tsx';
import { EmptyState } from '../../components/States.tsx';
import { useOpen } from '../../components/useOpen.ts';
import { readyParts, useCollection, type Item } from '../../data/useFirestore.ts';
import { usePeriods } from '../../data/usePeriods.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import shared from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { Checklist } from '../setup/Checklist.tsx';
import { NewPeriodSheet } from './NewPeriodSheet.tsx';
import styles from './periods.module.css';
import { StatusChip } from './StatusChip.tsx';

type ShiftTypes = Item<ShiftType>[];

const recurringItem = (settings: string, isDone: boolean) => ({
  key: 'recurring',
  label: t('setup.items.recurring'),
  isDone,
  to: `${settings}?section=shiftTypes`,
  linkLabel: t('setup.add'),
});

const cancelItem = (settings: string, isDone: boolean) => ({
  key: 'cancel',
  label: t('setup.items.cancel'),
  isDone,
  to: `${settings}?section=swaps`,
  linkLabel: t('setup.set'),
});

/** What the org still lacks before any period can be published. */
function OrgChecklist({ shiftTypes }: { shiftTypes: ShiftTypes }): React.JSX.Element | null {
  const { orgId, org } = useOrg();
  const hasRecurring = shiftTypes.some((item) => item.data.archivedAt === null);
  const hasCutoff = org.settings.selfCancelCutoffHours !== null;
  if (hasRecurring && hasCutoff) return null;
  const settings = `/o/${orgId}/admin/settings`;
  const items = [recurringItem(settings, hasRecurring), cancelItem(settings, hasCutoff)];
  return (
    <Card>
      <Checklist title={t('setup.orgTitle')} items={items} />
    </Card>
  );
}

/** Places taken, counted live from the shifts while members can still pick (picks never write the period). */
function LiveTaken({ periodId, places }: { periodId: string; places: number }): React.JSX.Element {
  const { orgId } = useOrg();
  const shifts = useCollection(`orgs/${orgId}/periods/${periodId}/shifts`, parseShift);
  const taken =
    shifts.status === 'ready'
      ? shifts.data.reduce((sum, item) => sum + item.data.assignments.length, 0)
      : null;
  return (
    <>{taken === null ? t('periods.places', { places }) : t('periods.taken', { taken, places })}</>
  );
}

function RecurringChip() {
  return (
    <span>
      <Chip tone="ok">
        <RefreshCw size={SIZE.iconSmall} aria-hidden="true" /> {t('periods.recurring')}
      </Chip>
    </span>
  );
}

function PeriodMeta({ id, data }: Item<Period>) {
  // Admins assign in drafts and closed periods too, and the stored `taken` is refreshed only by a
  // recheck, so it is trusted only once the period is archived and nothing can change.
  const isLive = data.status !== 'archived';
  const isAutoDraft = data.createdBy === 'system' && data.status === 'draft';
  return (
    <span className={shared.muted}>
      {isAutoDraft ? `${t('periods.auto')} · ` : ''}
      {isLive ? (
        <LiveTaken periodId={id} places={data.places} />
      ) : (
        t('periods.taken', { taken: data.taken, places: data.places })
      )}
    </span>
  );
}

function PeriodText(item: Item<Period>) {
  const { data } = item;
  return (
    <span className={styles.periodText}>
      <span className={styles.periodName}>
        <strong>{data.name}</strong>
        <StatusChip status={data.status} />
      </span>
      {data.recurrence?.enabled === true && <RecurringChip />}
      <PeriodMeta {...item} />
    </span>
  );
}

function PeriodCard(item: Item<Period>): React.JSX.Element {
  const { orgId } = useOrg();
  return (
    <li>
      <Link to={`/o/${orgId}/admin/periods/${item.id}`} className={styles.periodCard}>
        <PeriodText {...item} />
        <span className={styles.chevron}>
          <ChevronLeft size={SIZE.icon} aria-hidden="true" />
        </span>
      </Link>
    </li>
  );
}

function GuideActions({ onOpen }: { onOpen: () => void }) {
  const { orgId } = useOrg();
  return (
    <div className={styles.emptyActions}>
      <ButtonLink to={`/o/${orgId}/admin/periods/start`} variant="primary" fullWidth>
        <Sparkles size={SIZE.icon} aria-hidden="true" />
        <span>{t('periods.empty.guide')}</span>
      </ButtonLink>
      <Button variant="quiet" fullWidth onClick={onOpen}>
        {t('periods.empty.withoutGuide')}
      </Button>
    </div>
  );
}

/** With no periods yet: the first-period guide, or a plain new period. */
function NoPeriods({ onOpen }: { onOpen: () => void }) {
  return (
    <EmptyState
      icon={<CalendarDays size={SIZE.iconState} aria-hidden="true" />}
      title={t('periods.empty.title')}
      text={t('periods.empty.text')}
      action={<GuideActions onOpen={onOpen} />}
    />
  );
}

function usePeriodsData() {
  const { orgId } = useOrg();
  return readyParts({
    periods: usePeriods(orgId),
    shiftTypes: useCollection(`orgs/${orgId}/shiftTypes`, parseShiftType),
  });
}

type PeriodsData = Exclude<ReturnType<typeof usePeriodsData>, 'loading' | 'error'>;

function NewButton({ onOpen }: { onOpen: () => void }) {
  return (
    <div>
      <Button onClick={onOpen}>
        <Plus size={SIZE.icon} aria-hidden="true" />
        <span>{t('periods.new')}</span>
      </Button>
    </div>
  );
}

function PeriodList({ periods, shiftTypes, onOpen }: PeriodsData & { onOpen: () => void }) {
  return (
    <>
      <OrgChecklist shiftTypes={shiftTypes} />
      <p className={shared.muted}>{t('periods.intro')}</p>
      <NewButton onOpen={onOpen} />
      <ul className={styles.cards}>
        {periods.map((item) => (
          <PeriodCard key={item.id} id={item.id} data={item.data} />
        ))}
      </ul>
    </>
  );
}

function PeriodsBody(data: PeriodsData) {
  const creating = useOpen();
  return (
    <>
      {data.periods.length === 0 ? (
        <NoPeriods onOpen={creating.open} />
      ) : (
        <PeriodList {...data} onOpen={creating.open} />
      )}
      {creating.isOpen && <NewPeriodSheet {...data} onClose={creating.close} />}
    </>
  );
}

export function PeriodsScreen(): React.JSX.Element {
  const data = usePeriodsData();
  return (
    <OrgScreen
      title={t('nav.periods')}
      isAdminScreen
      status={typeof data === 'string' ? data : 'ready'}
    >
      {typeof data !== 'string' && <PeriodsBody {...data} />}
    </OrgScreen>
  );
}
