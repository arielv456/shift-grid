// The tile beside the open-stage headline: a target in amber while something is still missing, a
// party popper in green once every minimum is met. Decorative: the headline says the same in words.
import { PartyPopper, Target } from 'lucide-react';
import { SIZE } from '../theme/tokens.ts';
import styles from './member.module.css';

export function HeadlineIcon({ isComplete }: { isComplete: boolean }): React.JSX.Element {
  const Icon = isComplete ? PartyPopper : Target;
  const tone = isComplete ? styles.headlineIconDone : styles.headlineIconMissing;
  return (
    <span className={`${styles.headlineIcon ?? ''} ${tone ?? ''}`} aria-hidden="true">
      <Icon size={SIZE.icon} />
    </span>
  );
}
