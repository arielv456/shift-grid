// The clock line at the foot of a home card (design: M02-Home): until when the stage runs, or when it opens.
import { Clock } from 'lucide-react';
import { SIZE } from '../theme/tokens.ts';
import styles from './member.module.css';

export function TimeLine({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <p className={styles.timeLine}>
      <Clock size={SIZE.iconSmall} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
