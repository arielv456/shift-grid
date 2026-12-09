// The preferences as the board's roster sheet: each cell is one button that shows its mark in
// words, and a tap moves it to the next — can → prefer → cannot → can. Every tap saves at once, as
// the radio list does; offline the cells can't change. Periods that don't fit a roster keep the list.
import type { Preference } from '@shift-grid/rules';
import { RosterButton } from '../components/roster/RosterButton.tsx';
import styles from '../components/roster/roster.module.css';
import type { Roster, RosterRow } from '../components/roster/roster.ts';
import { LegendItem, RosterSheet, type CellInfo } from '../components/roster/RosterSheet.tsx';
import { t } from '../i18n/index.ts';
import { nameOf } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';
import type { PreferenceSaver } from './usePreferences.ts';

const NEXT_MARK: Record<Preference, Preference> = {
  can: 'prefer',
  prefer: 'cannot',
  cannot: 'can',
};
const TONE: Record<Preference, string | undefined> = {
  can: styles.can,
  prefer: styles.prefer,
  cannot: styles.cannot,
};

type Props = {
  roster: Roster;
  data: MemberPeriodData;
  saver: PreferenceSaver;
  isDisabled: boolean;
};

export function PreferenceRoster({ roster, data, saver, isDisabled }: Props): React.JSX.Element {
  return (
    <>
      <p className={styles.hint}>{t('preferences.rosterHint')}</p>
      <RosterSheet
        roster={roster}
        nameOf={(id) => nameOf(data.categories, id)}
        renderCell={(row, info) => (
          <MarkCell row={row} info={info} saver={saver} isDisabled={isDisabled} />
        )}
        legend={<Legend />}
      />
    </>
  );
}

type CellProps = { row: RosterRow; info: CellInfo; saver: PreferenceSaver; isDisabled: boolean };

function MarkCell({ row, info, saver, isDisabled }: CellProps): React.JSX.Element {
  const mark = saver.markOf(row.item.id);
  const next = (): void => {
    saver.mark(row.item.id, NEXT_MARK[mark]);
  };
  return (
    <RosterButton info={info} tone={TONE[mark]} onClick={next} isDisabled={isDisabled}>
      <span className={styles.status}>{t(`preferences.mark.${mark}`)}</span>
    </RosterButton>
  );
}

/** What a marked cell looks like; an unmarked one reads "can". */
function Legend(): React.JSX.Element {
  return (
    <>
      <LegendItem
        mark={<span className={styles.legendPrefer} />}
        text={t('preferences.mark.prefer')}
      />
      <LegendItem
        mark={<span className={styles.legendCannot} />}
        text={t('preferences.mark.cannot')}
      />
      <LegendItem mark={null} text={t('preferences.legendCan')} />
    </>
  );
}
