// A shift's hours in the condensed face, coloured by the part of the day it starts in, and the
// class that gives a whole row that colour (its edge). Colour is never alone: the hours and the
// category's name say the same in words.
import { dayPartOf, formatTimeRange, type DayPart, type LocalTime } from '@shift-grid/rules';
import { isolateRtl } from '../i18n/index.ts';
import { classNames } from './classNames.ts';
import styles from './partTone.module.css';

const TONE: Record<DayPart, string | undefined> = {
  day: styles.day,
  evening: styles.evening,
  night: styles.night,
};

/** The class that sets `--part`/`--part-soft` for a shift starting at `startLocal`. */
export const partTone = (startLocal: LocalTime): string | undefined => TONE[dayPartOf(startLocal)];

type Props = { startLocal: LocalTime; endLocal: LocalTime };

export function ShiftHours({ startLocal, endLocal }: Props): React.JSX.Element {
  return (
    <span className={classNames(styles.hours, partTone(startLocal))}>
      {isolateRtl(formatTimeRange(startLocal, endLocal))}
    </span>
  );
}
