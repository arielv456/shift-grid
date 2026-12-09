// A published period's live status on a phone (proposal 2026-12-mobile-review frame A): one
// summary card instead of four figure cards — staffed with its bar, members who completed, the feasibility
// fact in words, and "auto-fill" while shifts are empty — and a "⋯" sheet beside the stage for auto-fill,
// share and print. A desktop keeps the figure cards and the row of buttons.
import { Ellipsis, Printer, Share2, Wand } from 'lucide-react';
import { ButtonLink, IconButton } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { OptionButton } from '../../components/OptionButton.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useOpen, type Opening } from '../../components/useOpen.ts';
import { useSheetNavigate } from '../../components/useSheetNavigate.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import { notCompleted, staffing } from '../overview/overview.ts';
import styles from '../overview/overview.module.css';
import { AUTO_FILL, useShare } from '../overview/ShareActions.tsx';
import type { AdminPeriodData } from '../overview/useAdminPeriod.ts';
import { FeasibilityState } from './LiveFeasibility.tsx';

type Props = { data: AdminPeriodData; onToast: (text: string) => void };

/** Auto-fill writes assignments, so not once picking has ended. */
export const canAutoFill = (data: AdminPeriodData): boolean =>
  data.period.status !== 'closed' && data.period.status !== 'archived';

function SummaryRow({ label, part, whole }: { label: string; part: number; whole: number }) {
  return (
    <div className={styles.summaryRow}>
      <span>{label}</span>
      <strong className={styles.summaryFigure}>{`${String(part)}/${String(whole)}`}</strong>
    </div>
  );
}

function Bar({ part, whole }: { part: number; whole: number }) {
  const percent = whole === 0 ? 0 : Math.round((part / whole) * 100);
  return (
    <div className={styles.progress} aria-hidden="true">
      <div className={styles.progressBar} style={{ inlineSize: `${String(percent)}%` }} />
    </div>
  );
}

function AutoFill({ periodId }: { periodId: string }) {
  const { orgId } = useOrg();
  return (
    <ButtonLink
      to={`/o/${orgId}/admin/periods/${periodId}/auto?${AUTO_FILL}`}
      variant="outline"
      fullWidth
    >
      <Wand size={SIZE.iconMedium} aria-hidden="true" />
      <span>{t('autoDraft.autoFill')}</span>
    </ButtonLink>
  );
}

export function SummaryCard({ data }: { data: AdminPeriodData }): React.JSX.Element {
  const { staffed, total, open } = staffing(data.shifts);
  const done = data.members.length - notCompleted(data).length;
  return (
    <Card gap={12}>
      <SummaryRow label={t('overview.staffed')} part={staffed} whole={total} />
      <Bar part={staffed} whole={total} />
      <SummaryRow label={t('overview.completed')} part={done} whole={data.members.length} />
      <FeasibilityState data={data} />
      {open.length > 0 && canAutoFill(data) && <AutoFill periodId={data.periodId} />}
    </Card>
  );
}

type OptionsProps = Props & { onClose: () => void };

/** A handler that leaves the sheet for a page of this period. */
function usePeriodPage(periodId: string) {
  const { orgId } = useOrg();
  const navigate = useSheetNavigate();
  return (path: string) => () => {
    navigate(`/o/${orgId}/admin/periods/${periodId}${path}`);
  };
}

function useActionTargets({ data, onToast, onClose }: OptionsProps) {
  const share = useShare(data, onToast);
  const goTo = usePeriodPage(data.periodId);
  return {
    autoFill: goTo(`/auto?${AUTO_FILL}`),
    print: goTo('/print'),
    share: () => {
      onClose();
      share();
    },
  };
}

function ActionOptions(props: OptionsProps) {
  const go = useActionTargets(props);
  return (
    <>
      {canAutoFill(props.data) && (
        <OptionButton icon={Wand} label={t('autoDraft.autoFill')} onClick={go.autoFill} />
      )}
      <OptionButton icon={Share2} label={t('overview.share.button')} onClick={go.share} />
      <OptionButton icon={Printer} label={t('overview.print.button')} onClick={go.print} />
    </>
  );
}

const actionsSheet = (opening: Opening) => ({
  opened: opening.isOpen,
  onClose: opening.close,
  title: t('overview.actions'),
  secondary: { label: t('action.back'), onClick: opening.close },
});

/** "⋯" beside the stage on a phone: the period's actions in a sheet. */
export function PeriodActions(props: Props): React.JSX.Element {
  const actions = useOpen();
  return (
    <>
      <IconButton label={t('overview.actions')} onClick={actions.open}>
        <Ellipsis size={SIZE.iconMedium} aria-hidden="true" />
      </IconButton>
      <Sheet {...actionsSheet(actions)}>
        <ActionOptions {...props} onClose={actions.close} />
      </Sheet>
    </>
  );
}
