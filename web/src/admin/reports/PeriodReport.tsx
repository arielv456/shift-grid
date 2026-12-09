// One period's report (design: A07-Reports): each member's total and per-quota count, exchanges,
// giveaways and whether they completed, the shifts left empty, and the CSV for Excel. On the reports tab of
// "log and reports" and on an archived period's page. Admins only: the Rules
// refuse these reads to members.
import { formatDayDate, parseSwap, type Quota, type SwapDoc } from '@shift-grid/rules';
import { Download } from 'lucide-react';
import { where } from 'firebase/firestore';
import type { ReactNode } from 'react';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { InlineError, Notice, Skeleton } from '../../components/States.tsx';
import { downloadText } from '../../data/download.ts';
import { LIST_LIMIT, useCollection, type Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import type { AdminPeriodData } from '../overview/useAdminPeriod.ts';
import { columnTitles, periodReportCsv, quotaCount, statusText } from './reportCsv.ts';
import { reportView, type ReportView } from './reportData.ts';
import styles from './reports.module.css';

const CSV_TYPE = 'text/csv;charset=utf-8';

type ViewProps = { view: ReportView; data: AdminPeriodData };
type Quotas = Pick<Quota, 'id' | 'label'>[];
type Row = ReportView['report']['rows'][number];
type EmptyShift = ReportView['report']['emptyShifts'][number];

/** A phone scrolls the table sideways: the region takes focus so the keyboard can scroll it too. */
function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      className={styles.tableWrap}
      role="region"
      aria-label={label}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard (WCAG 2.1.1)
      tabIndex={0}
    >
      {children}
    </div>
  );
}

function TableHead({ quotas }: { quotas: Quotas }) {
  return (
    <thead>
      <tr>
        {columnTitles(quotas, (key) => t(key)).map((title, index) => (
          <th scope="col" key={index}>
            {title}
          </th>
        ))}
      </tr>
    </thead>
  );
}

type RowProps = { row: Row; names: Map<string, string>; quotas: Quotas };

function StatusCell({ row, quotas }: Omit<RowProps, 'names'>) {
  return (
    <td className={row.status.complete ? styles.ok : styles.warn}>{statusText(row, quotas)}</td>
  );
}

function MemberRow({ row, names, quotas }: RowProps) {
  return (
    <tr>
      <th scope="row">{names.get(row.memberId) ?? t('reports.formerMember')}</th>
      <td>{row.status.count}</td>
      {quotas.map((quota) => (
        <td key={quota.id}>{quotaCount(row, quota.id)}</td>
      ))}
      <td>{row.exchanges}</td>
      <td>{row.giveaways}</td>
      <StatusCell row={row} quotas={quotas} />
    </tr>
  );
}

function MemberRows({ view, quotas }: { view: ReportView; quotas: Quotas }) {
  return (
    <tbody>
      {view.report.rows.map((row) => (
        <MemberRow key={row.memberId} row={row} names={view.names} quotas={quotas} />
      ))}
    </tbody>
  );
}

function MembersTable({ view, data }: ViewProps) {
  const { quotas } = data.period.rules;
  return (
    <Card gap={12}>
      <ScrollRegion label={t('reports.membersTitle')}>
        <table className={styles.table}>
          <caption className={styles.srOnly}>{t('reports.membersTitle')}</caption>
          <TableHead quotas={quotas} />
          <MemberRows view={view} quotas={quotas} />
        </table>
      </ScrollRegion>
      {view.report.rows.length === 0 && <p className={styles.empty}>{t('reports.noMembers')}</p>}
    </Card>
  );
}

const missingText = (missing: number, headcount: number): string =>
  missing === headcount
    ? t('reports.missing', { missing })
    : t('reports.missingOf', { missing, headcount });

function EmptyShiftRow({ item, view, data }: ViewProps & { item: EmptyShift }) {
  const shift = view.shifts.get(item.shiftId);
  const category = nameOf(data.categories, shift?.timeCategoryId ?? null);
  return (
    <li className={styles.listRow}>
      <strong>{t('reports.emptyShift', { category, day: formatDayDate(item.date) })}</strong>
      <span className={styles.warnText}>
        {missingText(item.missing, shift?.headcount ?? item.missing)}
      </span>
    </li>
  );
}

function EmptyShiftList({ view, data }: ViewProps) {
  const { emptyShifts } = view.report;
  if (emptyShifts.length === 0) return <p className={styles.empty}>{t('reports.noEmpty')}</p>;
  return (
    <ul className={styles.list}>
      {emptyShifts.map((item) => (
        <EmptyShiftRow key={item.shiftId} item={item} view={view} data={data} />
      ))}
    </ul>
  );
}

function EmptyShifts({ view, data }: ViewProps) {
  const count = view.report.emptyShifts.length;
  return (
    <Card gap={12}>
      <h2 className={styles.cardTitle}>{t('reports.emptyTitle', { count })}</h2>
      <EmptyShiftList view={view} data={data} />
    </Card>
  );
}

/** The done swaps of a period, for its report's exchange and giveaway counts. */
function useDoneSwaps(periodId: string) {
  const { orgId } = useOrg();
  return useCollection(
    `orgs/${orgId}/swaps`,
    parseSwap,
    [where('status', '==', 'done'), where('periodId', '==', periodId)],
    `done-${periodId}`,
  );
}

/**
 * One period's report: the CSV, each member's counts and the empty shifts. On the reports screen under its
 * period picker, and on a closed period's page.
 */
export function PeriodReport({ data }: { data: AdminPeriodData }): React.JSX.Element {
  const swaps = useDoneSwaps(data.periodId);
  if (swaps.status === 'error') return <InlineError>{t('state.errorText')}</InlineError>;
  if (swaps.status !== 'ready') return <Skeleton label={t('state.loading')} />;
  return <ReportBody data={data} swaps={swaps.data} />;
}

function ExportButton({ view, data }: ViewProps) {
  const exportCsv = (): void => {
    const csv = periodReportCsv(view.report, view.names, data.period.rules.quotas);
    downloadText(csv, `report-${data.period.startDate}.csv`, CSV_TYPE);
  };
  return (
    // A cut-off list would export a partial report; the notice below says why.
    <Button variant="compact" disabled={data.isTruncated} onClick={exportCsv}>
      <Download size={SIZE.iconMedium} aria-hidden="true" />
      <span>{t('reports.exportCsv')}</span>
    </Button>
  );
}

function ReportBody({ data, swaps }: { data: AdminPeriodData; swaps: Item<SwapDoc>[] }) {
  const view = reportView(data, swaps);
  return (
    <div className={styles.page}>
      <div className={styles.controls}>
        <ExportButton view={view} data={data} />
      </div>
      {data.isTruncated && (
        <Notice title={t('reports.title')} text={t('overview.truncated', { max: LIST_LIMIT })} />
      )}
      <MembersTable view={view} data={data} />
      <EmptyShifts view={view} data={data} />
    </div>
  );
}
