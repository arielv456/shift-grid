// The period board as a roster sheet: the shared sheet with the board's cell — your shift,
// a free place, or a full or blocked one — and the legend of what each looks like.
import { Lock } from 'lucide-react';
import { LegendItem, RosterSheet } from '../components/roster/RosterSheet.tsx';
import type { Roster } from '../components/roster/roster.ts';
import styles from '../components/roster/roster.module.css';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import type { BoardRow } from './board.ts';
import type { OnOpen } from './BoardShift.tsx';
import { RosterCell } from './RosterCell.tsx';
import { nameOf } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

type Props = { roster: Roster<BoardRow>; data: MemberPeriodData; onOpen: OnOpen };

export function RosterBoard({ roster, data, onOpen }: Props): React.JSX.Element {
  return (
    <RosterSheet
      roster={roster}
      nameOf={(id) => nameOf(data.categories, id)}
      renderCell={(row, info) => <RosterCell row={row} info={info} data={data} onOpen={onOpen} />}
      legend={<Legend />}
    />
  );
}

/** What the dashed slot, the highlighter and the lock mean. */
function Legend(): React.JSX.Element {
  return (
    <>
      <LegendItem mark={<span className={styles.legendFree} />} text={t('board.legendFree')} />
      <LegendItem mark={<span className={styles.legendMine} />} text={t('board.mine')} />
      <LegendItem mark={<Lock size={SIZE.iconChip} />} text={t('board.legendTaken')} />
    </>
  );
}
