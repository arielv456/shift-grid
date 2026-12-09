// One cell of the board's roster sheet: opens the shift's sheet, as a board card does. Your
// shift carries the highlighter and its words, a free one a dashed slot with the places left, a full or
// blocked one a lock and muted text. The words, not the colour, carry the status.
import { type BoardStatus, type Org, type ShiftDoc } from '@shift-grid/rules';
import { Lock } from 'lucide-react';
import { RosterButton } from '../components/roster/RosterButton.tsx';
import styles from '../components/roster/roster.module.css';
import type { CellInfo } from '../components/roster/RosterSheet.tsx';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import { closedPlaces, namesOf, type BoardRow } from './board.ts';
import type { OnOpen } from './BoardShift.tsx';
import { reasonText } from './reasons.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

const TONE: Record<BoardStatus['kind'], string | undefined> = {
  mine: styles.mine,
  free: styles.free,
  full: styles.off,
  blocked: styles.off,
};

type Props = { row: BoardRow; info: CellInfo; data: MemberPeriodData; onOpen: OnOpen };

export function RosterCell({ row, info, data, onOpen }: Props): React.JSX.Element {
  const { item, status } = row;
  const open = (): void => {
    onOpen(item.id, status.kind === 'mine');
  };
  return (
    <RosterButton info={info} tone={TONE[status.kind]} onClick={open}>
      <CellStatus shift={item.data} status={status} data={data} />
    </RosterButton>
  );
}

type StatusProps = { shift: ShiftDoc; status: BoardStatus; data: MemberPeriodData };

function CellStatus({ shift, status, data }: StatusProps): React.JSX.Element {
  const { org } = useOrg();
  if (status.kind === 'mine') return <span className={styles.markWords}>{t('board.mine')}</span>;
  if (status.kind === 'free') return <FreeStatus left={status.left} />;
  return (
    <span className={styles.status}>
      <Lock size={SIZE.iconChip} aria-hidden="true" />
      {offText(status, shift, data, org)}
    </span>
  );
}

function FreeStatus({ left }: { left: number }): React.JSX.Element {
  return (
    <>
      <span className={styles.status}>{t('board.cellFree')}</span>
      <span className={styles.sub}>{t('board.closedPlaces', { left })}</span>
    </>
  );
}

/** Full: who is on it, after a word for readers; blocked: the places while closed, or the short reason. */
function offText(status: BoardStatus, shift: ShiftDoc, data: MemberPeriodData, org: Org) {
  if (status.kind === 'full') {
    return (
      <>
        <span className={styles.srOnly}>{`${t('board.reason.FULL')}: `}</span>
        {namesOf(shift).join(', ')}
      </>
    );
  }
  if (status.kind !== 'blocked') return null;
  const left = closedPlaces(status, shift);
  if (left !== null) return t('board.closedPlaces', { left });
  return reasonText(status.failure, data, org.timezone).chip;
}
