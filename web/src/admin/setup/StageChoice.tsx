// How members get their shifts, as two plain choices with this period's real times: the
// members choose for themselves (first come first served) or the admins assign. Used by the period
// editor's step 2 and by the first-period guide; the caller works the times out and saves the choice.
import { formatInstantDayDate, wallClock, type Stage } from '@shift-grid/rules';
import { Chip } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import shared from '../../org/org.module.css';
import { METHOD_KEYS } from '../periods/StageSheet.tsx';
import styles from './guide.module.css';

export type StageChoiceValue = 'open' | 'manual';

const MINUTE_MS = 60_000;

const NO_BREAK_SPACE = '\u00a0';

/** A day and time, "Friday 4.12 19:00", on one line: a narrow card must never part a day from its hour. */
const dayTime = (at: number, timeZone: string): string =>
  `${formatInstantDayDate(at, timeZone)} ${wallClock(at, timeZone).time}`.replaceAll(
    ' ',
    NO_BREAK_SPACE,
  );

/** "from Friday 4.12 19:00 until …"; a window that ends at midnight ends "at the end of" the day before. */
export function stageWhenText(stage: Stage, timeZone: string): string {
  const from = dayTime(stage.startsAt, timeZone);
  const to =
    wallClock(stage.endsAt, timeZone).time === '00:00'
      ? t('periods.choice.endOf', { day: formatInstantDayDate(stage.endsAt - MINUTE_MS, timeZone) })
      : dayTime(stage.endsAt, timeZone);
  return t('periods.choice.when', { from, to });
}

type Props = {
  /** The period's name: the choice is for this period only. */
  periodName: string;
  open: Stage;
  manual: Stage;
  value: StageChoiceValue;
  onChange: (value: StageChoiceValue) => void;
  timeZone: string;
};

export function StageChoice(props: Props): React.JSX.Element {
  return (
    <fieldset className={styles.options}>
      <legend className={shared.subhead}>{t('periods.choice.legend')}</legend>
      <p className={shared.muted}>{t('periods.choice.appliesTo', { name: props.periodName })}</p>
      {(['open', 'manual'] as const).map((choice) => (
        <StageOption key={choice} choice={choice} {...props} />
      ))}
    </fieldset>
  );
}

const RADIO = { type: 'radio', name: 'stage-choice', className: styles.radio } as const;

function StageOption({ choice, value, onChange, ...props }: Props & { choice: StageChoiceValue }) {
  const choose = (): void => {
    onChange(choice);
  };
  return (
    <label className={styles.option}>
      <input {...RADIO} checked={value === choice} onChange={choose} />
      <OptionTexts choice={choice} stage={props[choice]} timeZone={props.timeZone} />
    </label>
  );
}

function OptionTitle({ choice }: { choice: StageChoiceValue }) {
  return (
    <span className={styles.optionTitle}>
      {t(METHOD_KEYS[choice])}
      {choice === 'open' && <Chip tone="ok">{t('periods.choice.recommended')}</Chip>}
    </span>
  );
}

type TextsProps = { choice: StageChoiceValue; stage: Stage; timeZone: string };

function OptionTexts({ choice, stage, timeZone }: TextsProps) {
  return (
    <>
      <OptionTitle choice={choice} />
      <span className={styles.optionText}>
        {t(choice === 'open' ? 'periods.choice.openText' : 'periods.choice.manualText')}
      </span>
      <span className={[styles.optionText, shared.muted].join(' ')}>
        {stageWhenText(stage, timeZone)}
      </span>
    </>
  );
}
