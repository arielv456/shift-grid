// The roster sheet (proposal 2026-12-roster): one table per week, a row per day and a
// column per time category on a phone, turned on its side on a desktop so Sunday to Saturday run across.
// The category, its icon, its colour and — when the whole column shares them — its hours sit in the header
// once. A shift's own calendar tags stay in its cell; a day's label shows a tag only when every shift that
// day carries it. What a cell shows is the screen's: the board, preferences and the admin overview each
// pass their own cell.
import {
  formatDate,
  formatDateRange,
  formatDayDate,
  formatDayName,
  formatTimeRange,
  type ShiftDoc,
} from '@shift-grid/rules';
import { isolate, isolateRtl, t } from '../../i18n/index.ts';
import { classNames } from '../classNames.ts';
import { DayPartGlyph } from '../DayPartIcon.tsx';
import { useIsDesktop } from '../useIsDesktop.ts';
import {
  shortHours,
  weekSlots,
  type Roster,
  type RosterColumn,
  type RosterDay,
  type RosterRow,
  type RosterWeek,
} from './roster.ts';
import styles from './roster.module.css';

/** What a cell is told about its shift, beyond the row itself. */
export type CellInfo = {
  /** "day, category, hours:" — said before the cell's own words (table headers are not read in Tab order). */
  label: string;
  /** The hours, when the column header does not show them. */
  hours: string | null;
  /** The shift's calendar tags that its day's label does not already show. */
  tags: string[];
};

type Props<Row extends RosterRow> = {
  roster: Roster<Row>;
  /** The name of a category (time category or calendar tag) by its id. */
  nameOf: (categoryId: string) => string;
  renderCell: (row: Row, info: CellInfo) => React.ReactNode;
  /** What the cells' looks mean; null when the screen already says it. */
  legend: React.ReactNode;
};
type WeekProps<Row extends RosterRow> = Props<Row> & {
  week: RosterWeek<Row>;
  isCaptionShown: boolean;
};

const PART_TONE = { day: styles.day, evening: styles.evening, night: styles.night } as const;

export function RosterSheet<Row extends RosterRow>(props: Props<Row>): React.JSX.Element {
  const Week = useIsDesktop() ? DaysAcross : DaysDown;
  const isCaptionShown = props.roster.weeks.length > 1;
  return (
    <div className={styles.roster}>
      {props.roster.weeks.map((week) => (
        <Week key={week.start} {...props} week={week} isCaptionShown={isCaptionShown} />
      ))}
      {props.legend !== null && <p className={styles.legend}>{props.legend}</p>}
    </div>
  );
}

/** One entry of a legend: its sample (decorative) and its words. */
type LegendProps = { mark: React.ReactNode; text: string };

export function LegendItem({ mark, text }: LegendProps): React.JSX.Element {
  return (
    <span className={styles.legendItem}>
      <span aria-hidden="true">{mark}</span>
      {text}
    </span>
  );
}

/** The week's dates, e.g. 6–12 in December; a one-week sheet keeps it for screen readers only. */
function captionOf(week: RosterWeek): string {
  const first = week.days[0]?.date;
  const last = week.days.at(-1)?.date;
  if (first === undefined || last === undefined) return t('board.rosterCaption');
  return first === last ? formatDayDate(first) : formatDateRange(first, last);
}

type TableProps = {
  week: RosterWeek;
  isCaptionShown: boolean;
  className: string | undefined;
  head: React.ReactNode;
  children: React.ReactNode;
};

/** A week's table: its caption, a header row after an empty corner, and the body rows. */
function WeekTable({ week, isCaptionShown, className, head, children }: TableProps) {
  const caption = captionOf(week);
  return (
    <table className={classNames(styles.table, className)}>
      <caption className={isCaptionShown ? styles.caption : styles.srOnly}>{caption}</caption>
      <thead>
        <tr>
          <td className={styles.corner} />
          {head}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/** A phone: a row per day, a column per time category. */
function DaysDown<Row extends RosterRow>(props: WeekProps<Row>): React.JSX.Element {
  const head = props.roster.columns.map((column) => (
    <ColumnHeader key={column.categoryId} column={column} nameOf={props.nameOf} />
  ));
  return (
    <WeekTable {...props} className={styles.down} head={head}>
      {props.week.days.map((day) => (
        <DayRow key={day.date} {...props} day={day} />
      ))}
    </WeekTable>
  );
}

function DayRow<Row extends RosterRow>(props: WeekProps<Row> & { day: RosterDay<Row> }) {
  const { day, roster } = props;
  return (
    <tr>
      <DayHeader day={day} nameOf={props.nameOf} />
      {day.cells.map((row, index) => (
        <Cell key={roster.columns[index]?.categoryId} {...props} row={row} index={index} />
      ))}
    </tr>
  );
}

/** A desktop: Sunday to Saturday across, a row per time category — seven columns, whatever the period. */
function DaysAcross<Row extends RosterRow>(props: WeekProps<Row>): React.JSX.Element {
  const head = <SlotHeaders week={props.week} nameOf={props.nameOf} />;
  return (
    <WeekTable {...props} className={styles.across} head={head}>
      {props.roster.columns.map((column, index) => (
        <PartRow key={column.categoryId} {...props} column={column} index={index} />
      ))}
    </WeekTable>
  );
}

type NameOf = (categoryId: string) => string;

function SlotHeaders({ week, nameOf }: { week: RosterWeek; nameOf: NameOf }) {
  return weekSlots(week).map((day, weekday) =>
    day ? (
      <DayHeader key={day.date} day={day} nameOf={nameOf} scope="col" />
    ) : (
      <td key={weekday} className={styles.pad} />
    ),
  );
}

type PartRowProps<Row extends RosterRow> = WeekProps<Row> & { column: RosterColumn; index: number };

function PartRow<Row extends RosterRow>(props: PartRowProps<Row>): React.JSX.Element {
  const { column, index, week } = props;
  return (
    <tr>
      <ColumnHeader column={column} nameOf={props.nameOf} scope="row" />
      {weekSlots(week).map((day, weekday) =>
        day ? (
          <Cell key={day.date} {...props} day={day} row={day.cells[index] ?? null} index={index} />
        ) : (
          <td key={weekday} className={styles.pad} />
        ),
      )}
    </tr>
  );
}

type HeaderProps = { column: RosterColumn; nameOf: NameOf; scope?: 'col' | 'row' };

function ColumnHeader({ column, nameOf, scope = 'col' }: HeaderProps): React.JSX.Element {
  return (
    <th scope={scope} className={classNames(styles.partHeader, PART_TONE[column.part])}>
      <span className={styles.partName}>
        <DayPartGlyph part={column.part} />
        {nameOf(column.categoryId)}
      </span>
      {column.hours !== null && <ColumnHours hours={column.hours} />}
    </th>
  );
}

/**
 * A column's hours. A phone's narrow column shows them on the hour as "06–14", as the approved frame
 * does (proposal 2026-12-roster); screen readers and the desktop get the full range.
 */
function ColumnHours({ hours }: { hours: string }): React.JSX.Element {
  const short = shortHours(hours);
  if (short === hours) return <span className={styles.hours}>{isolateRtl(hours)}</span>;
  return (
    <span className={styles.hours}>
      <span className={styles.hoursLong}>{isolateRtl(hours)}</span>
      <span className={styles.hoursShort} aria-hidden="true">
        {isolateRtl(short)}
      </span>
    </span>
  );
}

type DayHeaderProps = { day: RosterDay; nameOf: NameOf; scope?: 'col' | 'row' };

function DayHeader({ day, nameOf, scope = 'row' }: DayHeaderProps): React.JSX.Element {
  const tags = day.sharedTagIds.map(nameOf).filter(Boolean);
  return (
    <th scope={scope} className={classNames(styles.dayHeader, tags.length > 0 && styles.holy)}>
      <span className={styles.date}>{formatDate(day.date)}</span>
      <span className={styles.dayName}>{formatDayName(day.date)}</span>
      {tags.length > 0 && <span className={styles.dayTag}>{tags.map(isolate).join(', ')}</span>}
    </th>
  );
}

type CellProps<Row extends RosterRow> = WeekProps<Row> & {
  day: RosterDay<Row>;
  row: Row | null;
  index: number;
};

/** An empty cell — no shift that day, or hidden by a filter — is no tap target, only words for readers. */
function Cell<Row extends RosterRow>(props: CellProps<Row>): React.JSX.Element {
  const { row, roster, index } = props;
  const column = roster.columns[index];
  return (
    <td className={styles.td}>
      {row && column ? (
        props.renderCell(row, infoOf(row.item.data, column, props.day, props.nameOf))
      ) : (
        <span className={styles.srOnly}>{t('board.noShift')}</span>
      )}
    </td>
  );
}

function infoOf(shift: ShiftDoc, column: RosterColumn, day: RosterDay, nameOf: NameOf) {
  const hours = isolateRtl(formatTimeRange(shift.startLocal, shift.endLocal));
  const category = nameOf(column.categoryId);
  const tags = shift.categoryIds
    .filter((id) => id !== shift.timeCategoryId && !day.sharedTagIds.includes(id))
    .map((id) => isolate(nameOf(id)));
  const label = t('board.cellLabel', { day: formatDayDate(day.date), category, hours });
  return { label, hours: column.hours === null ? hours : null, tags } satisfies CellInfo;
}
