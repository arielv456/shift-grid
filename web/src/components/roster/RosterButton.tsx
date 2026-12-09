// The button that fills a roster cell: its words for a screen reader first — day, category, hours —
// then what the screen shows, then the hours and calendar tags when the headers do not already carry them.
import { classNames } from '../classNames.ts';
import styles from './roster.module.css';
import type { CellInfo } from './RosterSheet.tsx';

type Props = {
  info: CellInfo;
  /** The cell's look: a style of `roster.module.css` (mine, free, off, …). */
  tone: string | undefined;
  onClick: () => void;
  isDisabled?: boolean;
  children: React.ReactNode;
};

export function RosterButton(props: Props): React.JSX.Element {
  const { info, tone, onClick, isDisabled = false, children } = props;
  const className = classNames(styles.cell, tone);
  return (
    <button type="button" className={className} onClick={onClick} disabled={isDisabled}>
      <span className={styles.srOnly}>{`${info.label} `}</span>
      {children}
      {info.hours !== null && <span className={styles.sub}>{info.hours}</span>}
      {info.tags.length > 0 && <span className={styles.tag}>{info.tags.join(', ')}</span>}
    </button>
  );
}
