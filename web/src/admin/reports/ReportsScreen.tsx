// Reports, the second tab of "log and reports" (design: A07-Reports): a period picker,
// the printable board and the chosen period's report. Admins only: the route sits under the admin
// layout and the Rules refuse these reads to members.
import { CalendarDays } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { ButtonLink } from '../../components/Button.tsx';
import { SelectField } from '../../components/Field.tsx';
import { EmptyState } from '../../components/States.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen, StatusScreen } from '../../org/OrgScreen.tsx';
import { SIZE } from '../../theme/tokens.ts';
import { LogTabs } from '../log/LogTabs.tsx';
import { PERIOD_PARAM, useSharedAdminPeriod } from '../overview/AdminPeriodLayout.tsx';
import { PrintLink } from '../overview/ShareActions.tsx';
import type { AdminPeriodData } from '../overview/useAdminPeriod.ts';
import { STATUS_KEYS } from '../periods/StatusChip.tsx';
import { PeriodReport } from './PeriodReport.tsx';
import styles from './reports.module.css';

const periodOptions = (data: AdminPeriodData) =>
  data.periods.map((item) => ({
    value: item.id,
    label: `${item.data.name} · ${t(STATUS_KEYS[item.data.status])}`,
  }));

/** Moves the reports to another period, through the shared period parameter. */
function usePickPeriod(): (periodId: string) => void {
  const [, setParams] = useSearchParams();
  return (periodId) => {
    setParams({ [PERIOD_PARAM]: periodId });
  };
}

function PeriodPicker({ data }: { data: AdminPeriodData }) {
  const choose = usePickPeriod();
  return (
    <div className={styles.picker}>
      <SelectField
        label={t('overview.period')}
        value={data.periodId}
        options={periodOptions(data)}
        onChange={choose}
      />
    </div>
  );
}

function ReportControls({ data }: { data: AdminPeriodData }) {
  return (
    <div className={styles.controls}>
      <PeriodPicker data={data} />
      {data.period.status !== 'draft' && (
        <PrintLink periodId={data.periodId} label={t('reports.print')} />
      )}
    </div>
  );
}

function Reports({ data }: { data: AdminPeriodData }) {
  const { org } = useOrg();
  return (
    <OrgScreen title={t('nav.log')} context={org.name} isAdminScreen>
      <LogTabs value="reports" />
      <div className={styles.page}>
        <ReportControls data={data} />
        <PeriodReport data={data} />
      </div>
    </OrgScreen>
  );
}

function ToPeriods() {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}/admin/periods`} variant="secondary">
      {t('overview.toPeriods')}
    </ButtonLink>
  );
}

function NoReports() {
  return (
    <OrgScreen title={t('nav.log')} isAdminScreen>
      <LogTabs value="reports" />
      <EmptyState
        icon={<CalendarDays size={SIZE.iconState} aria-hidden="true" />}
        title={t('overview.noPeriodTitle')}
        text={t('overview.noPeriodText')}
        action={<ToPeriods />}
      />
    </OrgScreen>
  );
}

export function ReportsScreen(): React.JSX.Element {
  const { loaded } = useSharedAdminPeriod();
  if (loaded.status !== 'ready')
    return <StatusScreen title={t('nav.log')} status={loaded.status} />;
  if (loaded.data === null) return <NoReports />;
  return <Reports data={loaded.data} />;
}
