// One shift on the period board (design: M03-Board): its name and hours, post and tags, and a status
// chip — yours, free with the places left, full, or blocked with a short reason. The whole card is one
// button that opens the shift's sheet; the chip's text, not its colour, carries the status.
import { type BoardStatus, type Org, type ShiftDoc } from '@shift-grid/rules';
import { Check, Lock } from 'lucide-react';
import { classNames } from '../components/classNames.ts';
import { DayPartIcon } from '../components/DayPartIcon.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import styles from './member.module.css';
import { closedPlaces, namesOf } from './board.ts';
import { reasonText } from './reasons.ts';
import { ShiftDetail } from './ShiftDetail.tsx';
import { shiftText, type ShiftText } from './shiftText.ts';
import type { MemberPeriodData } from './useMemberPeriod.ts';

export type OnOpen = (shiftId: string, isMine: boolean) => void;

type Props = {
  item: Item<ShiftDoc>;
  status: BoardStatus;
  data: MemberPeriodData;
  onOpen: OnOpen;
};

const TONE: Record<BoardStatus['kind'], string | undefined> = {
  mine: styles.cardMine,
  free: styles.cardFree,
  full: styles.cardOff,
  blocked: styles.cardOff,
};
const CHIP: Record<BoardStatus['kind'], string | undefined> = {
  mine: styles.chipMine,
  free: styles.chipFree,
  full: styles.chipOff,
  blocked: styles.chipOff,
};

/** A full or blocked shift: the card steps back. */
const isOffKind = (status: BoardStatus): boolean =>
  status.kind === 'full' || status.kind === 'blocked';

export function BoardShift({ item, status, data, onOpen }: Props): React.JSX.Element {
  const text = shiftText(item.data, data);
  const open = (): void => {
    onOpen(item.id, status.kind === 'mine');
  };
  const className = classNames(styles.shiftCard, TONE[status.kind]);
  return (
    <button type="button" className={className} onClick={open}>
      {/* The name is the card's own text (WCAG 2.5.3); the day, shown above the column, is said first. */}
      <span className={styles.srOnly}>{`${text.day}, `}</span>
      <ShiftMain shift={item.data} status={status} text={text} />
      <StatusChip shift={item.data} status={status} data={data} />
    </button>
  );
}

/** A shift with several places names who is on it; a single place says it in the "full" chip. */
function namesLine(shift: ShiftDoc, status: BoardStatus, people: string): string | null {
  const names = namesOf(shift);
  if (shift.headcount <= 1 || names.length === 0 || status.kind === 'full') return null;
  return t('board.names', { people, names: names.join(', ') });
}

type MainProps = { shift: ShiftDoc; status: BoardStatus; text: ShiftText };

function ShiftMain({ shift, status, text }: MainProps): React.JSX.Element {
  const { org } = useOrg();
  const names = namesLine(shift, status, org.terms.memberPlural);
  return (
    <>
      <DayPartIcon startLocal={shift.startLocal} isMuted={isOffKind(status)} />
      <span className={styles.shiftMain}>
        <span className={`${styles.shiftTitle ?? ''} ${styles.noWrap ?? ''}`}>{text.title}</span>
        <ShiftDetail text={text} className={styles.shiftDetail} />
        {names !== null && <span className={styles.shiftDetail}>{names}</span>}
      </span>
    </>
  );
}

function chipText(status: BoardStatus, shift: ShiftDoc, data: MemberPeriodData, org: Org): string {
  switch (status.kind) {
    case 'mine':
      return t('board.mine');
    case 'free':
      return t('board.free', { left: status.left });
    case 'full':
      return t('board.fullNames', { names: namesOf(shift).join(', ') });
    case 'blocked':
      return closedText(status, shift) ?? reasonText(status.failure, data, org.timezone).chip;
  }
}

/** Picking closed and places left: the places, with the lock. */
function closedText(status: BoardStatus, shift: ShiftDoc): string | null {
  const left = closedPlaces(status, shift);
  return left === null ? null : t('board.closedPlaces', { left });
}

/** The lock says "closed" to the eye; a screen reader hears it after the places. */
function ClosedForReaders({ status, shift }: { status: BoardStatus; shift: ShiftDoc }) {
  if (closedPlaces(status, shift) === null) return null;
  return <span className={styles.srOnly}>{`, ${t('board.reason.PERIOD_CLOSED')}`}</span>;
}

type ChipProps = { shift: ShiftDoc; status: BoardStatus; data: MemberPeriodData };

function StatusChip({ shift, status, data }: ChipProps): React.JSX.Element {
  const { org } = useOrg();
  const isOff = isOffKind(status);
  return (
    <span className={`${styles.chip ?? ''} ${CHIP[status.kind] ?? ''}`}>
      {isOff && <Lock size={SIZE.iconSmall} aria-hidden="true" />}
      {status.kind === 'mine' && <Check size={SIZE.iconSmall} aria-hidden="true" />}
      {chipText(status, shift, data, org)}
      <ClosedForReaders status={status} shift={shift} />
    </span>
  );
}
