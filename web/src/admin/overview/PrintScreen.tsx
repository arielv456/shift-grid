// The printable board: A4 landscape, a table by day, always light whatever the screen's theme. It is
// a page of its own, without the menus, so the printout holds only the board (no completion status).
import type { CSSProperties } from 'react';
import { Button, ButtonLink } from '../../components/Button.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import { colorVariables } from '../../theme/css-variables.ts';
import { useSharedAdminPeriod } from './AdminPeriodLayout.tsx';
import { boardDays, type BoardDay, type BoardShift } from './board-text.ts';
import type { AdminPeriodData } from './useAdminPeriod.ts';
import styles from './print.module.css';

/** The light scheme's colour variables, set on the page itself so the board prints light. */
const LIGHT = colorVariables('light') as CSSProperties;

const whoText = (shift: BoardShift): string => {
  const open = shift.openPlaces > 0 ? [t('overview.print.open', { count: shift.openPlaces })] : [];
  return [...shift.names, ...open].join(', ');
};

function ShiftRow({ shift, day, isFirst }: { shift: BoardShift; day: BoardDay; isFirst: boolean }) {
  return (
    <tr>
      {isFirst && (
        <th scope="rowgroup" rowSpan={day.shifts.length}>
          {day.day}
        </th>
      )}
      <td className={styles.nowrap}>{shift.title}</td>
      <td>{shift.post}</td>
      <td>{whoText(shift)}</td>
    </tr>
  );
}

/** One day as its own row group, so its header covers exactly its rows. */
function DayRows({ day }: { day: BoardDay }): React.JSX.Element {
  return (
    <tbody>
      {day.shifts.map((shift, index) => (
        <ShiftRow key={shift.id} shift={shift} day={day} isFirst={index === 0} />
      ))}
    </tbody>
  );
}

const COLUMNS = [
  'overview.print.day',
  'overview.print.shift',
  'overview.print.post',
  'overview.print.names',
] as const;

function PrintHead() {
  return (
    <thead>
      <tr>
        {COLUMNS.map((key) => (
          <th key={key} scope="col">
            {t(key)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function PrintTable({ data }: { data: AdminPeriodData }) {
  return (
    <table className={styles.printTable}>
      <PrintHead />
      {boardDays(data).map((day) => (
        <DayRows key={day.date} day={day} />
      ))}
    </table>
  );
}

function BackLink({ periodId }: { periodId: string }) {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}/admin/periods/${periodId}`}>{t('overview.print.back')}</ButtonLink>
  );
}

function PrintTools({ periodId }: { periodId: string }) {
  const print = (): void => {
    window.print();
  };
  return (
    <div className={styles.printTools}>
      <BackLink periodId={periodId} />
      <Button variant="compactPrimary" onClick={print}>
        {t('overview.print.go')}
      </Button>
    </div>
  );
}

function PrintTitle({ data }: { data: AdminPeriodData }) {
  const { org } = useOrg();
  return (
    <h1 id="print-title" className={styles.printTitle}>
      {t('overview.share.header', { org: org.name, period: data.period.name })}
    </h1>
  );
}

function PrintPage({ data }: { data: AdminPeriodData }) {
  return (
    <main className={styles.printPage} style={LIGHT}>
      <PrintTools periodId={data.periodId} />
      <PrintTitle data={data} />
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a region that scrolls sideways on a phone must take keyboard focus to scroll (WCAG 2.1.1, axe scrollable-region-focusable) */}
      <div className={styles.scroll} role="region" aria-labelledby="print-title" tabIndex={0}>
        <PrintTable data={data} />
      </div>
    </main>
  );
}

/** Nothing to print yet (a draft) or no period: the way back to the periods list. */
function NoPrint({ status }: { status: 'loading' | 'error' | 'ready' }) {
  const { orgId } = useOrg();
  return (
    <OrgScreen title={t('overview.print.title')} isAdminScreen status={status}>
      <ButtonLink to={`/o/${orgId}/admin/periods`} variant="secondary">
        {t('overview.print.back')}
      </ButtonLink>
    </OrgScreen>
  );
}

export function PrintScreen(): React.JSX.Element {
  const { loaded } = useSharedAdminPeriod();
  if (loaded.status !== 'ready' || loaded.data === null || loaded.data.period.status === 'draft') {
    return <NoPrint status={loaded.status} />;
  }
  return <PrintPage data={loaded.data} />;
}
