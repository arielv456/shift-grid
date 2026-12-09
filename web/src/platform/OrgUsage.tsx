// Usage by org: a table on a computer, a card per
// org on a phone. Numbers only; org names come from the live org list.
import { formatDate } from '@shift-grid/rules';
import { Card, Chip } from '../components/Card.tsx';
import { t } from '../i18n/index.ts';
import styles from './usage.module.css';
import { NONE, numberOr } from './UsageParts.tsx';
import { percent, type OrgRowView } from './usageView.ts';

function staffing(usage: OrgRowView['usage']): string {
  const period = usage?.activePeriod;
  if (!period) return NONE;
  return t('usage.staffingValue', {
    percent: percent(period.taken, period.places),
    taken: period.taken,
    places: period.places,
  });
}

function statusChip(row: OrgRowView): React.JSX.Element {
  if (row.live.status === 'disabled') {
    return <Chip tone="neutralMuted">{t('platform.statusDisabled')}</Chip>;
  }
  if (row.live.activeMembers === 0) return <Chip tone="warn">{t('usage.waitingForAdmin')}</Chip>;
  return <Chip tone="ok">{t('platform.statusActive')}</Chip>;
}

const lastAdmin = (row: OrgRowView): string =>
  row.usage?.lastAdminActionDate ? formatDate(row.usage.lastAdminActionDate) : NONE;

const COLUMNS = [
  'members',
  'admins',
  'active7',
  'staffing',
  'swaps',
  'pending',
  'lastAdmin',
] as const;

function cells(row: OrgRowView): Record<(typeof COLUMNS)[number], string> {
  return {
    members: String(row.live.activeMembers),
    admins: numberOr(row.usage?.admins),
    active7: numberOr(row.usage?.active7),
    staffing: staffing(row.usage),
    swaps: numberOr(row.usage?.swapsThisMonth),
    pending: String(row.live.pendingJoins),
    lastAdmin: lastAdmin(row),
  };
}

export function OrgUsage({ rows }: { rows: OrgRowView[] }): React.JSX.Element {
  return (
    <Card gap={8}>
      <h2 className={styles.cardTitle}>{t('usage.byOrg')}</h2>
      <OrgTable rows={rows} />
      <ul className={styles.orgCards}>
        {rows.map((row) => (
          <OrgCardItem key={row.live.orgId} row={row} />
        ))}
      </ul>
    </Card>
  );
}

function OrgTable({ rows }: { rows: OrgRowView[] }): React.JSX.Element {
  return (
    <div className={styles.orgTable}>
      <table className={styles.table}>
        <TableHead />
        <tbody>
          {rows.map((row) => (
            <TableRow key={row.live.orgId} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TableHead(): React.JSX.Element {
  return (
    <thead>
      <tr>
        <th scope="col">{t('usage.col.org')}</th>
        <th scope="col">{t('usage.col.status')}</th>
        {COLUMNS.map((key) => (
          <th key={key} scope="col">
            {t(`usage.col.${key}`)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function TableRow({ row }: { row: OrgRowView }): React.JSX.Element {
  const values = cells(row);
  return (
    <tr>
      <th scope="row">{row.live.name}</th>
      <td>{statusChip(row)}</td>
      {COLUMNS.map((key) => (
        <td key={key} className={styles.numbers}>
          {values[key]}
        </td>
      ))}
    </tr>
  );
}

function OrgCardItem({ row }: { row: OrgRowView }): React.JSX.Element {
  const values = cells(row);
  return (
    <li className={styles.orgCard}>
      <OrgHead row={row} />
      <dl className={styles.facts}>
        {COLUMNS.map((key) => (
          <Fact key={key} label={t(`usage.col.${key}`)} value={values[key]} />
        ))}
      </dl>
    </li>
  );
}

function OrgHead({ row }: { row: OrgRowView }): React.JSX.Element {
  return (
    <div className={styles.orgHead}>
      <strong>{row.live.name}</strong>
      {statusChip(row)}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.numbers}>{value}</dd>
    </div>
  );
}
