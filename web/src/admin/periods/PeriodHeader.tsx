// The period editor's header (design: A03-Period): status, name, dates and shift count; for a draft,
// "delete draft" with a confirm step. "Publish" is in step 4, under the check that decides it.
import { formatDateRange, type Period } from '@shift-grid/rules';
import { useSheetNavigate } from '../../components/useSheetNavigate.ts';
import { call, type Answer } from '../../api/call.ts';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { useOpen } from '../../components/useOpen.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { StatusChip } from './StatusChip.tsx';
import styles from './periods.module.css';
import { ErrorLine } from '../../api/ErrorLine.tsx';

type HeaderProps = { periodId: string; period: Period; shiftCount: number };

const headerLine = (period: Period, shiftCount: number): string =>
  [
    formatDateRange(period.startDate, period.endDate),
    ...(period.createdBy === 'system' ? [t('periods.header.auto')] : []),
    t('periods.header.shifts', { count: shiftCount }),
  ].join(' · ');

function HeaderText({ period, shiftCount }: Omit<HeaderProps, 'periodId'>) {
  return (
    <div className={styles.headerText}>
      <StatusChip status={period.status} />
      <h2 className={styles.headerTitle}>{period.name}</h2>
      <p className={shared.muted}>{headerLine(period, shiftCount)}</p>
    </div>
  );
}

const deleteRequest = (periodId: string, orgId: string) => () =>
  call<Answer<object, string>>('deletePeriod', { periodId }, { orgId });

function useDeleteRequest(periodId: string) {
  const { orgId } = useOrg();
  const navigate = useSheetNavigate();
  const removal = useAction();
  const confirm = (): void => {
    removal.run(deleteRequest(periodId, orgId), () => {
      navigate(`/o/${orgId}/admin/periods`);
    });
  };
  return { removal, confirm };
}

function useDeleteDraft(periodId: string) {
  const request = useDeleteRequest(periodId);
  const deleting = useOpen();
  const open = (): void => {
    request.removal.clearError();
    deleting.open();
  };
  return { ...request, deleting, open };
}

type Deleter = ReturnType<typeof useDeleteDraft>;

const deleteSheet = ({ removal, deleting, confirm }: Deleter) => ({
  opened: deleting.isOpen,
  onClose: deleting.close,
  title: t('periods.delete.title'),
  text: t('periods.delete.text'),
  primary: {
    label: removal.isBusy ? t('state.saving') : t('periods.delete.confirm'),
    danger: true,
    busy: removal.isBusy,
    onClick: confirm,
  },
  secondary: { label: t('action.back'), onClick: deleting.close },
});

function DeleteButton({ onClick }: { onClick: () => void }) {
  return (
    <div className={shared.actions}>
      <Button variant="quiet" onClick={onClick}>
        {t('periods.header.delete')}
      </Button>
    </div>
  );
}

export function PeriodHeader({ periodId, period, shiftCount }: HeaderProps): React.JSX.Element {
  const deleter = useDeleteDraft(periodId);
  return (
    <Card>
      <div className={styles.header}>
        <HeaderText period={period} shiftCount={shiftCount} />
        {period.status === 'draft' && <DeleteButton onClick={deleter.open} />}
      </div>
      <Sheet {...deleteSheet(deleter)}>
        <ErrorLine code={deleter.removal.errorCode} />
      </Sheet>
    </Card>
  );
}
