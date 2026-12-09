// The tile at the start of a shift card: a sun, a sunset or a moon in the colour of the part of the day the
// shift starts in. Decorative: the card's own text names the time category and the hours.
import { dayPartOf, type DayPart, type LocalTime } from '@shift-grid/rules';
import { MoonStar, Sun, Sunset, type LucideIcon } from 'lucide-react';
import { SIZE } from '../theme/tokens.ts';
import styles from './DayPartIcon.module.css';
import { classNames } from './classNames.ts';

const ICON: Record<DayPart, LucideIcon> = { day: Sun, evening: Sunset, night: MoonStar };
const TONE: Record<DayPart, string | undefined> = {
  day: styles.day,
  evening: styles.evening,
  night: styles.night,
};

/** The bare icon of a part of the day, in the current colour: a roster column's header. */
export function DayPartGlyph({ part }: { part: DayPart }): React.JSX.Element {
  const Icon = ICON[part];
  return <Icon size={SIZE.iconSmall} aria-hidden="true" />;
}

type Props = { startLocal: LocalTime; isMuted?: boolean };

export function DayPartIcon({ startLocal, isMuted = false }: Props): React.JSX.Element {
  const part = dayPartOf(startLocal);
  const Icon = ICON[part];
  return (
    <span
      className={classNames(styles.tile, TONE[part], isMuted && styles.muted)}
      aria-hidden="true"
    >
      <Icon size={SIZE.icon} />
    </span>
  );
}
