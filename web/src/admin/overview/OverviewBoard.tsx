// The week board (design: A01-Overview week board): on a phone a list by day, on a desktop a grid
// with a row per kind of shift and a column per day, with names. A shift with a place left opens gap
// filling; a longer period pages week by week.
import {
  addDays,
  formatDateRange,
  formatDayDate,
  type LocalDate,
  type ShiftDoc,
} from '@shift-grid/rules';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { IconButton } from '../../components/Button.tsx';
import { rosterOf } from '../../components/roster/roster.ts';
import { Card } from '../../components/Card.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import { byStart } from './board-text.ts';
import { isOpen } from './overview.ts';
import styles from './overview.module.css';
import { hoursText } from '../shiftLine.ts';
import { OverviewRoster } from './OverviewRoster.tsx';
import type { AdminPeriodData } from './useAdminPeriod.ts';

const WEEK_DAYS = 7;

type Row = { key: string; label: string; startLocal: string; shifts: Item<ShiftDoc>[] };

const rowKey = (shift: ShiftDoc): string =>
  shift.shiftTypeId ?? `${shift.postId}|${shift.startLocal}|${shift.endLocal}`;

const newRow = (key: string, shift: ShiftDoc, data: AdminPeriodData): Row => ({
  key,
  label: nameOf(data.categories, shift.timeCategoryId),
  startLocal: shift.startLocal,
  shifts: [],
});

/** A row per shift type; a one-off shift joins the row of its post and hours. */
function groupRows(shifts: Item<ShiftDoc>[], data: AdminPeriodData): Row[] {
  const rows = new Map<string, Row>();
  for (const item of shifts) {
    const key = rowKey(item.data);
    const row = rows.get(key) ?? newRow(key, item.data, data);
    row.shifts.push(item);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.startLocal.localeCompare(b.startLocal));
}

function rowsOf(shifts: Item<ShiftDoc>[], data: AdminPeriodData): Row[] {
  const sorted = groupRows(shifts, data);
  // Two rows with one name (two posts at night): the post tells them apart.
  return sorted.map((row) => {
    const isShared = sorted.filter((other) => other.label === row.label).length > 1;
    const post = row.shifts[0] ? nameOf(data.posts, row.shifts[0].data.postId) : '';
    return isShared ? { ...row, label: `${row.label} · ${post}` } : row;
  });
}

const namesOf = (shift: ShiftDoc): string =>
  shift.assignments.map((assignment) => assignment.displayName).join(', ');

/** What a shift shows: the names, "empty", or the names and how many places are left. */
function ShiftWho({ shift }: { shift: ShiftDoc }): React.JSX.Element {
  const left = shift.headcount - shift.assignedMemberIds.length;
  if (left <= 0) return <span className={styles.who}>{namesOf(shift)}</span>;
  return (
    <span className={styles.whoOpen}>
      {shift.assignedMemberIds.length === 0
        ? t('overview.emptyCell')
        : `${namesOf(shift)} · ${t('overview.openPlaces', { count: left })}`}
    </span>
  );
}

type CellProps = {
  item: Item<ShiftDoc>;
  when: string;
  to: string;
  className: string;
  children: ReactNode;
};

/**
 * The visible text stays the cell's flex children and its accessible name; only the context a sighted
 * reader gets from the row and column is added for screen readers.
 */
function Where({ when }: { when: string }) {
  return <span className={styles.srOnly}>{when}: </span>;
}

function ClosedCell({ when, className, children }: CellProps) {
  return (
    <div className={className}>
      <Where when={when} />
      {children}
    </div>
  );
}

function OpenCell({ when, to, className, children }: CellProps) {
  return (
    <Link to={to} className={`${className} ${styles.cellOpen ?? ''}`}>
      <Where when={when} />
      {children}
      <span className={styles.srOnly}>, {t('overview.cellAction')}</span>
    </Link>
  );
}

/** A shift with a place left opens gap filling. */
function ShiftCell(props: CellProps): React.JSX.Element {
  return isOpen(props.item.data) ? <OpenCell {...props} /> : <ClosedCell {...props} />;
}

/** The week's days within the period, its shifts in time order, and the way to each shift's gap. */
type Week = {
  data: AdminPeriodData;
  days: LocalDate[];
  shifts: Item<ShiftDoc>[];
  toGap: (shiftId: string) => string;
};

const weekDays = (week: LocalDate, { startDate, endDate }: AdminPeriodData['period']) =>
  Array.from({ length: WEEK_DAYS }, (_, index) => addDays(week, index)).filter(
    (day) => day >= startDate && day <= endDate,
  );

function useWeek(data: AdminPeriodData, week: LocalDate): Week {
  const { orgId } = useOrg();
  const days = weekDays(week, data.period);
  const shifts = data.shifts.filter((item) => days.includes(item.data.date)).sort(byStart);
  const toGap = (shiftId: string): string =>
    `/o/${orgId}/admin/periods/${data.periodId}/shift/${shiftId}`;
  return { data, days, shifts, toGap };
}

/** The kind and hours: "night 22:00–06:00". */
const kindHours = (shift: ShiftDoc, data: AdminPeriodData): string =>
  [nameOf(data.categories, shift.timeCategoryId), hoursText(shift)].filter(Boolean).join(' · ');

function DayShift({ item, day, view }: { item: Item<ShiftDoc>; day: LocalDate; view: Week }) {
  const cell = { when: formatDayDate(day), to: view.toGap(item.id) };
  return (
    <ShiftCell item={item} {...cell} className={styles.listItem ?? ''}>
      <span className={styles.listName}>{kindHours(item.data, view.data)}</span>
      <ShiftWho shift={item.data} />
    </ShiftCell>
  );
}

function DaySection({ day, view }: { day: LocalDate; view: Week }) {
  const shifts = view.shifts.filter((item) => item.data.date === day);
  if (shifts.length === 0) return null;
  return (
    <section className={styles.day} aria-label={formatDayDate(day)}>
      <h3 className={styles.dayTitle}>{formatDayDate(day)}</h3>
      {shifts.map((item) => (
        <DayShift key={item.id} item={item} day={day} view={view} />
      ))}
    </section>
  );
}

/** Phone: a list by day. */
function DayList({ view }: { view: Week }) {
  return (
    <div className={styles.byDay}>
      {view.days.map((day) => (
        <DaySection key={day} day={day} view={view} />
      ))}
    </div>
  );
}

const whenOf = ({ data: shift }: Item<ShiftDoc>, data: AdminPeriodData): string =>
  `${formatDayDate(shift.date)} ${nameOf(data.categories, shift.timeCategoryId)} ${hoursText(shift)}`;

function GridCell({ item, view }: { item: Item<ShiftDoc>; view: Week }) {
  const cell = { when: whenOf(item, view.data), to: view.toGap(item.id) };
  return (
    <ShiftCell item={item} {...cell} className={styles.gridCell ?? ''}>
      <ShiftWho shift={item.data} />
    </ShiftCell>
  );
}

function GridDay({ shifts, view }: { shifts: Item<ShiftDoc>[]; view: Week }) {
  return (
    <div className={styles.gridDay}>
      {shifts.map((item) => (
        <GridCell key={item.id} item={item} view={view} />
      ))}
    </div>
  );
}

function GridRow({ row, view }: { row: Row; view: Week }) {
  return (
    <div className={styles.gridRow}>
      <span className={styles.gridLabel}>{row.label}</span>
      {view.days.map((day) => (
        <GridDay
          key={day}
          shifts={row.shifts.filter((item) => item.data.date === day)}
          view={view}
        />
      ))}
    </div>
  );
}

function GridHeads({ days }: { days: LocalDate[] }) {
  return (
    <>
      <span aria-hidden="true" />
      {days.map((day) => (
        <span key={day} className={styles.gridHead}>
          {formatDayDate(day)}
        </span>
      ))}
    </>
  );
}

/** Desktop: a row per kind of shift, a column per day. */
function WeekGrid({ view }: { view: Week }) {
  const rows = rowsOf(view.shifts, view.data);
  if (rows.length === 0) return null;
  const style = { '--days': String(view.days.length) } as React.CSSProperties;
  return (
    <div className={styles.grid} style={style}>
      <GridHeads days={view.days} />
      {rows.map((row) => (
        <GridRow key={row.key} row={row} view={view} />
      ))}
    </div>
  );
}

const WEEK_BUTTONS = {
  previous: { label: 'overview.weekPrev', Icon: ChevronRight, by: -1 },
  following: { label: 'overview.weekNext', Icon: ChevronLeft, by: 1 },
} as const;

type WeekButtonProps = {
  kind: keyof typeof WEEK_BUTTONS;
  weeks: LocalDate[];
  index: number;
  onWeek: (week: LocalDate) => void;
};

function WeekButton({ kind, weeks, index, onWeek }: WeekButtonProps) {
  const { label, Icon, by } = WEEK_BUTTONS[kind];
  const target = weeks[index + by];
  const go = (): void => {
    if (target) onWeek(target);
  };
  return (
    <IconButton label={t(label)} disabled={target === undefined} onClick={go}>
      <Icon size={SIZE.icon} aria-hidden="true" />
    </IconButton>
  );
}

type BoardProps = {
  data: AdminPeriodData;
  weeks: LocalDate[];
  week: LocalDate;
  onWeek: (week: LocalDate) => void;
};

function WeekNav({ weeks, week, onWeek, days }: Omit<BoardProps, 'data'> & { days: LocalDate[] }) {
  const paging = { weeks, index: weeks.indexOf(week), onWeek };
  return (
    <div className={styles.weekNav}>
      <WeekButton kind="previous" {...paging} />
      <span className={styles.weekLabel}>
        {formatDateRange(days[0] ?? week, days.at(-1) ?? week)}
      </span>
      <WeekButton kind="following" {...paging} />
    </div>
  );
}

/** The shared roster sheet when the period fits one, else the week grid paged by week. */
export function OverviewBoard(props: BoardProps): React.JSX.Element {
  const rows = props.data.shifts.map((item) => ({ item }));
  const roster = rosterOf(rows, rows);
  return (
    <Card gap={12}>
      <h2 className={styles.cardTitle}>{t('overview.board')}</h2>
      <p className={styles.hint}>{t('overview.boardHint')}</p>
      {roster ? <OverviewRoster data={props.data} roster={roster} /> : <WeekBoard {...props} />}
    </Card>
  );
}

function WeekBoard({ data, weeks, week, onWeek }: BoardProps): React.JSX.Element {
  const view = useWeek(data, week);
  return (
    <>
      {weeks.length > 1 && <WeekNav weeks={weeks} week={week} days={view.days} onWeek={onWeek} />}
      {view.shifts.length === 0 && <p className={styles.hint}>{t('overview.noShifts')}</p>}
      <DayList view={view} />
      <WeekGrid view={view} />
    </>
  );
}
