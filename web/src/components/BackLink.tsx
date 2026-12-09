// A link back to the screen above, at the top of a screen's content and on every screen size: gap filling,
// the auto-assign draft and a step of the period editor. The arrow points right: back, in RTL.
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { SIZE } from '../theme/tokens.ts';
import styles from './BackLink.module.css';
import { BACK_STATE } from './scrollMemory.ts';

export function BackLink({ to, label }: { to: string; label: string }): React.JSX.Element {
  return (
    // The screen above opens where it was left.
    <Link to={to} state={BACK_STATE} className={styles.backLink}>
      <ChevronRight size={SIZE.icon} aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );
}
