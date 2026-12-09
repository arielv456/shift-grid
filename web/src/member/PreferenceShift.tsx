// One shift on the preferences screen (M04-Preferences): its line and the three marks as a radio
// group — "prefer" / "can" (the default) / "cannot". Native radios, so arrow keys and screen readers work
// as they do everywhere; the labels carry the look of the design's buttons.
import { PREFERENCE_MARKS, type Preference, type ShiftDoc } from '@shift-grid/rules';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import styles from './preferences.module.css';
import { shiftText, type ShiftText } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import type { PreferenceSaver } from './usePreferences.ts';

type Props = {
  item: Item<ShiftDoc>;
  data: MemberPeriodData;
  saver: PreferenceSaver;
  /** Offline or an old build: the marks can't be saved, so they can't be changed. */
  isDisabled: boolean;
  /** The period has more than one post: name it, or two posts at the same hours look the same. */
  isPostShown: boolean;
};

export function PreferenceShift(props: Props): React.JSX.Element {
  const { item, isPostShown } = props;
  const text = shiftText(item.data, props.data);
  const titleId = `pref-${item.id}`;
  return (
    <article className={styles.shift}>
      <ShiftHeading id={titleId} text={text} isPostShown={isPostShown} />
      <div role="radiogroup" aria-labelledby={titleId} className={styles.options}>
        {PREFERENCE_MARKS.map((option) => (
          <MarkOption key={option} {...props} option={option} name={titleId} />
        ))}
      </div>
    </article>
  );
}

type HeadingProps = { id: string; text: ShiftText; isPostShown: boolean };

function ShiftHeading({ id, text, isPostShown }: HeadingProps): React.JSX.Element {
  return (
    <span id={id} className={styles.heading}>
      {/* The day is the column's heading; screen readers hear it with the shift. */}
      <span className={styles.srOnly}>{text.day}</span>
      {/* As the design: the tags on the title line; the post line only when it tells shifts apart. */}
      <span className={styles.shiftTitle}>
        {isPostShown ? text.title : [text.title, ...text.tags].join(', ')}
      </span>
      {isPostShown && <span className={styles.shiftDetail}>{text.detail}</span>}
    </span>
  );
}

type OptionProps = Props & { option: Preference; name: string };

const optionClass = (option: Preference, mark: Preference): string =>
  [styles.option, option === mark ? styles[`on_${option}`] : ''].filter(Boolean).join(' ');

function MarkOption(props: OptionProps): React.JSX.Element {
  const { item, saver, option } = props;
  const mark = saver.markOf(item.id);
  const choose = (): void => {
    saver.mark(item.id, option);
  };
  return (
    <label className={optionClass(option, mark)}>
      <MarkRadio {...props} isChecked={option === mark} onChange={choose} />
      {t(`preferences.mark.${option}`)}
    </label>
  );
}

type RadioProps = OptionProps & { isChecked: boolean; onChange: () => void };

function MarkRadio(props: RadioProps): React.JSX.Element {
  return (
    <input
      type="radio"
      className={styles.radio}
      name={props.name}
      value={props.option}
      checked={props.isChecked}
      disabled={props.isDisabled}
      onChange={props.onChange}
    />
  );
}
