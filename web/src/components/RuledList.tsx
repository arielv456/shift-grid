// A list of like rows is one box with hairlines between the rows, not a card per row. A shift's row
// carries its part of the day as a coloured edge; a list grouped by day has a header per day.
import type { LocalTime } from '@shift-grid/rules';
import { classNames } from './classNames.ts';
import { ShiftDate } from './DatedShift.tsx';
import styles from './ruled.module.css';
import { partTone } from './ShiftHours.tsx';

export function RuledList({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className={styles.list}>{children}</div>;
}

type RowProps = { children: React.ReactNode; partOf?: LocalTime; isMuted?: boolean };

/** One row of a ruled list: its content in a line, actions at the end; a shift's row has its part's edge. */
export function RuledRow({ children, partOf, isMuted = false }: RowProps): React.JSX.Element {
  const tone = partOf === undefined ? undefined : classNames(styles.parted, partTone(partOf));
  return (
    <article className={classNames(styles.row, tone, isMuted && styles.muted)}>{children}</article>
  );
}

/** The heading level follows the page's outline: 2 right under the page title, 3 under a section's. */
type DayProps = { date: string; isHoly?: boolean; level?: 2 | 3 };

/** A day's header inside a ruled list: the date in the display face; Shabbat and holidays in their tint. */
export function RuledDay({ date, isHoly = false, level = 3 }: DayProps): React.JSX.Element {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <Heading className={classNames(styles.day, isHoly && styles.holy)}>
      <ShiftDate date={date} />
    </Heading>
  );
}
