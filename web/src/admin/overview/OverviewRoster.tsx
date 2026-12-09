// The week board as the shared roster sheet: the board's table with names in the cells. An
// empty place is a dashed "empty" slot, and any shift with a place left is a link to gap filling.
// Periods that don't fit a roster keep OverviewBoard's own grid.
import { Link } from 'react-router';
import { classNames } from '../../components/classNames.ts';
import styles from '../../components/roster/roster.module.css';
import type { Roster, RosterRow } from '../../components/roster/roster.ts';
import { RosterSheet, type CellInfo } from '../../components/roster/RosterSheet.tsx';
import { t } from '../../i18n/index.ts';
import { namesOf } from '../../member/board.ts';
import { nameOf } from '../../member/shiftText.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { isOpen } from './overview.ts';
import type { AdminPeriodData } from './useAdminPeriod.ts';

type Props = { data: AdminPeriodData; roster: Roster };

export function OverviewRoster({ data, roster }: Props): React.JSX.Element {
  return (
    <RosterSheet
      roster={roster}
      nameOf={(id) => nameOf(data.categories, id)}
      renderCell={(row, info) => <OverviewCell row={row} info={info} data={data} />}
      legend={null}
    />
  );
}

/** The names, "empty", or the names and how many places are left. */
function Who({ row }: { row: RosterRow }): React.JSX.Element {
  const shift = row.item.data;
  const left = shift.headcount - shift.assignedMemberIds.length;
  if (shift.assignedMemberIds.length === 0) {
    return <span className={styles.status}>{t('overview.emptyCell')}</span>;
  }
  return (
    <>
      <span className={styles.status}>{namesOf(shift)}</span>
      {left > 0 && <span className={styles.sub}>{t('overview.openPlaces', { count: left })}</span>}
    </>
  );
}

type CellProps = { row: RosterRow; info: CellInfo; data: AdminPeriodData };

function OverviewCell({ row, info, data }: CellProps): React.JSX.Element {
  const { orgId } = useOrg();
  if (!isOpen(row.item.data)) return <ClosedCell row={row} info={info} />;
  return (
    <Link
      to={`/o/${orgId}/admin/periods/${data.periodId}/shift/${row.item.id}`}
      className={classNames(styles.cell, styles.free)}
    >
      <CellWords row={row} info={info} />
      <span className={styles.srOnly}>{`, ${t('overview.cellAction')}`}</span>
    </Link>
  );
}

function ClosedCell({ row, info }: { row: RosterRow; info: CellInfo }): React.JSX.Element {
  return (
    <div className={classNames(styles.cell, styles.filled)}>
      <CellWords row={row} info={info} />
    </div>
  );
}

/** What every cell says: its place for a screen reader, who is on it, and hours or tags not in a header. */
function CellWords({ row, info }: { row: RosterRow; info: CellInfo }): React.JSX.Element {
  return (
    <>
      <span className={styles.srOnly}>{`${info.label} `}</span>
      <Who row={row} />
      {info.hours !== null && <span className={styles.sub}>{info.hours}</span>}
      {info.tags.length > 0 && <span className={styles.tag}>{info.tags.join(', ')}</span>}
    </>
  );
}
