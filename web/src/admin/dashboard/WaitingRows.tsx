// The rows of "waiting for you" on the admin dashboard: a swap waiting for an admin or a join
// request, each with "approve" and "decline", and the sheet that confirms the answer.
import {
  formatDayDate,
  formatInstantDate,
  formatTimeRange,
  parseShift,
  type Category,
  type MemberDoc,
  type ShiftDoc,
  type SwapDoc,
} from '@shift-grid/rules';
import { Button } from '../../components/Button.tsx';
import { Chip } from '../../components/Card.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { InlineError } from '../../components/States.tsx';
import { useDocument, type Item } from '../../data/useFirestore.ts';
import { t } from '../../i18n/index.ts';
import { nameOf } from '../../member/shiftText.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from './dashboard.module.css';

export type WaitingRow =
  | { kind: 'swap'; at: number; item: Item<SwapDoc> }
  | { kind: 'join'; at: number; item: Item<MemberDoc> };
export type Asked =
  | { kind: 'swap'; item: Item<SwapDoc>; title: string; approve: boolean }
  | { kind: 'join'; item: Item<MemberDoc>; approve: boolean };
type Names = Map<string, string>;
type Categories = Item<Category>[];

const shiftWords = (shift: ShiftDoc, categories: Categories): string =>
  [
    nameOf(categories, shift.timeCategoryId),
    formatDayDate(shift.date),
    formatTimeRange(shift.startLocal, shift.endLocal),
  ]
    .filter(Boolean)
    .join(' · ');

function useShiftLine(periodId: string, shiftId: string | null, categories: Categories) {
  const { orgId } = useOrg();
  const shift = useDocument(
    shiftId && `orgs/${orgId}/periods/${periodId}/shifts/${shiftId}`,
    parseShift,
  );
  if (shift.status !== 'ready' || shift.data === null) return '';
  return shiftWords(shift.data, categories);
}

function swapTitle(swap: SwapDoc, names: Names): string {
  const nameOfMember = (memberId: string | null): string =>
    (memberId && names.get(memberId)) ?? t('reports.formerMember');
  const from = nameOfMember(swap.from.memberId);
  if (swap.type === 'exchange') {
    return t('swaps.approvalExchange', { from, to: nameOfMember(swap.to?.memberId ?? null) });
  }
  return swap.takenBy
    ? t('swaps.approvalTake', { from, taker: nameOfMember(swap.takenBy) })
    : t('swaps.approvalGiveaway', { from });
}

type Answering = {
  /** The row's name for the buttons' accessible names. */
  name: string;
  isBusy: boolean;
  onAsk: (approve: boolean) => void;
};

type RowProps = Answering & { chip: string; title: string; line: string };

const ANSWERS = {
  approve: {
    variant: 'compactPrimary',
    label: 'dashboard.approve',
    named: 'dashboard.approveNamed',
  },
  decline: { variant: 'compact', label: 'dashboard.decline', named: 'dashboard.declineNamed' },
} as const;

function AnswerButton({ kind, name, isBusy, onAsk }: Answering & { kind: keyof typeof ANSWERS }) {
  const { variant, label, named } = ANSWERS[kind];
  const ask = (): void => {
    onAsk(kind === 'approve');
  };
  return (
    <Button variant={variant} disabled={isBusy} aria-label={t(named, { name })} onClick={ask}>
      {t(label)}
    </Button>
  );
}

function RowText({ chip, title, line }: RowProps) {
  return (
    <div className={styles.waitText}>
      <span>
        <Chip tone="neutral">{chip}</Chip>
      </span>
      <strong>{title}</strong>
      {line !== '' && <span className={styles.meta}>{line}</span>}
    </div>
  );
}

function Row(props: RowProps): React.JSX.Element {
  return (
    <li className={styles.waitRow}>
      <RowText {...props} />
      <div className={styles.waitActions}>
        <AnswerButton kind="approve" {...props} />
        <AnswerButton kind="decline" {...props} />
      </div>
    </li>
  );
}

type Asking = { isBusy: boolean; onAsk: (asked: Asked) => void };
type SwapRowProps = Asking & { item: Item<SwapDoc>; names: Names; categories: Categories };

/** The swap does not record which minimum it would break: the reason is the org's setting. */
function useSwapLine({ item, categories }: SwapRowProps): string {
  const { org } = useOrg();
  const swap = item.data;
  const given = useShiftLine(swap.periodId, swap.from.shiftId, categories);
  const other = useShiftLine(swap.periodId, swap.to?.shiftId ?? null, categories);
  const reason = t(
    org.settings.swapApproval === 'admin'
      ? 'log.approvals.adminLine'
      : 'log.approvals.belowMinLine',
  );
  return [[given, other].filter(Boolean).join(' ⇄ '), reason].filter(Boolean).join(' · ');
}

const swapChip = (swap: SwapDoc): string =>
  t(swap.type === 'exchange' ? 'dashboard.kind.exchange' : 'dashboard.kind.giveaway');

function SwapRow(props: SwapRowProps): React.JSX.Element {
  const { item, names, isBusy, onAsk } = props;
  const title = swapTitle(item.data, names);
  const line = useSwapLine(props);
  const ask = (approve: boolean): void => {
    onAsk({ kind: 'swap', item, title, approve });
  };
  const row = { chip: swapChip(item.data), title, line, name: title };
  return <Row {...row} isBusy={isBusy} onAsk={ask} />;
}

type JoinRowProps = Asking & { item: Item<MemberDoc>; timeZone: string };

const joinLine = (member: MemberDoc, timeZone: string): string =>
  t('log.approvals.joinLine', { date: formatInstantDate(member.joinedAt, timeZone) });

function JoinRow({ item, timeZone, isBusy, onAsk }: JoinRowProps): React.JSX.Element {
  const name = item.data.displayName;
  const ask = (approve: boolean): void => {
    onAsk({ kind: 'join', item, approve });
  };
  const row = { chip: t('dashboard.kind.join'), title: name, line: joinLine(item.data, timeZone) };
  return <Row {...row} name={name} isBusy={isBusy} onAsk={ask} />;
}

type ItemProps = Asking & {
  row: WaitingRow;
  names: Names;
  categories: Categories;
  timeZone: string;
};

export function WaitingItem({ row, ...shared }: ItemProps): React.JSX.Element {
  if (row.kind === 'swap') return <SwapRow item={row.item} {...shared} />;
  return <JoinRow item={row.item} {...shared} />;
}

type ConfirmProps = {
  asked: Asked;
  isBusy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
};

function confirmTitle(asked: Asked): string {
  if (asked.kind === 'swap') {
    return t(asked.approve ? 'dashboard.confirm.approveSwap' : 'dashboard.confirm.declineSwap');
  }
  return t(asked.approve ? 'dashboard.confirm.approveJoin' : 'dashboard.confirm.declineJoin');
}

const confirmTexts = (asked: Asked) => ({
  title: confirmTitle(asked),
  line: asked.kind === 'swap' ? asked.title : asked.item.data.displayName,
  text: t(asked.kind === 'swap' ? 'dashboard.confirm.swapText' : 'dashboard.confirm.joinText'),
});

const confirmButton = ({ asked, isBusy, onConfirm }: ConfirmProps) => ({
  label: t(asked.approve ? 'dashboard.approve' : 'dashboard.decline'),
  danger: !asked.approve,
  busy: isBusy,
  onClick: onConfirm,
});

export function ConfirmSheet(props: ConfirmProps): React.JSX.Element {
  const { asked, error, onClose } = props;
  return (
    <Sheet
      opened
      onClose={onClose}
      {...confirmTexts(asked)}
      primary={confirmButton(props)}
      secondary={{ label: t('action.back'), onClick: onClose }}
    >
      {error !== null && <InlineError>{error}</InlineError>}
    </Sheet>
  );
}
