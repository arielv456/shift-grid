// The per-period report as a CSV file: the A07 columns with Hebrew headers, one row per member.
// Text leaves the page, so it is formatted without Unicode isolates (`tPlain`).
import { TOTAL_RULE_ID, toCsv, type PeriodReport, type Quota } from '@shift-grid/rules';
import { tPlain } from '../../i18n/index.ts';

type Row = PeriodReport['rows'][number];
type QuotaLabel = Pick<Quota, 'id' | 'label'>;
type Names = Map<string, string>;

/** The status cell: done, or what is still missing, by rule label (the A07 status column). */
export function statusText(row: Row, quotas: QuotaLabel[]): string {
  if (row.status.complete) return tPlain('reports.statusComplete');
  const labels = row.status.missing.map((item) =>
    item.ruleId === TOTAL_RULE_ID
      ? tPlain('reports.column.total')
      : (quotas.find((quota) => quota.id === item.ruleId)?.label ?? item.ruleId),
  );
  return tPlain('reports.statusMissing', { rules: labels.join(', ') });
}

/** A member's count for one quota. */
export const quotaCount = (row: Row, quotaId: string): number =>
  row.status.byQuota.find((item) => item.ruleId === quotaId)?.count ?? 0;

/** The A07 columns before and after the per-quota ones. */
const LEAD_COLUMNS = ['reports.column.member', 'reports.column.total'] as const;
const TAIL_COLUMNS = [
  'reports.column.exchanges',
  'reports.column.giveaways',
  'reports.column.status',
] as const;
type ColumnKey = (typeof LEAD_COLUMNS)[number] | (typeof TAIL_COLUMNS)[number];

/** The column titles, in order; `translate` is `t` on screen and `tPlain` in the file. */
export function columnTitles(
  quotas: QuotaLabel[],
  translate: (key: ColumnKey) => string,
): string[] {
  return [
    ...LEAD_COLUMNS.map((key) => translate(key)),
    ...quotas.map((quota) => quota.label),
    ...TAIL_COLUMNS.map((key) => translate(key)),
  ];
}

/**
 * The file for one period. `names` maps member IDs to display names; a member with no name there (a full
 * deletion) shows as a former member.
 */
export function periodReportCsv(report: PeriodReport, names: Names, quotas: QuotaLabel[]): string {
  const rows = report.rows.map((row) => [
    names.get(row.memberId) ?? tPlain('reports.formerMember'),
    row.status.count,
    ...quotas.map((quota) => quotaCount(row, quota.id)),
    row.exchanges,
    row.giveaways,
    statusText(row, quotas),
  ]);
  return toCsv(
    columnTitles(quotas, (key) => tPlain(key)),
    rows,
  );
}
