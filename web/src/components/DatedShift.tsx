// A shift row leads with its date in the display face and the day's name under it; the member's own
// shift sits under the highlighter stroke. Home's "my shifts" and the swap cards share these pieces.
import { formatDate, formatDayName } from '@shift-grid/rules';
import styles from './dated.module.css';

export function ShiftDate({ date }: { date: string }): React.JSX.Element {
  return (
    <span className={styles.date}>
      <span className={styles.dateNumber}>{formatDate(date)}</span>
      <span className={styles.dayName}>{formatDayName(date)}</span>
    </span>
  );
}

/** Words under the highlighter: the member's own shift. */
export function Marked({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <span className={styles.marked}>{children}</span>;
}

type ShiftProps = { category: string; time: string };

/**
 * A shift under the highlighter that may break between its category and its hours, never inside the
 * hours (broken after the dash they read backwards in RTL): a narrow row keeps room for its buttons.
 */
export function MarkedShift({ category, time }: ShiftProps): React.JSX.Element {
  return (
    <span className={`${styles.marked ?? ''} ${styles.wraps ?? ''}`}>
      {category} <span className={styles.time}>{time}</span>
    </span>
  );
}
