// "waiting for you" on the admin dashboard: swaps waiting
// for an admin and join requests, oldest first, one row each with "approve" and "decline". Each answer
// opens a confirm sheet; the server checks both sides again before it applies a swap. The sheet
// and its action live here, not in the row, because the row leaves the list once the answer lands.
import type { Category } from '@shift-grid/rules';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { errorText } from '../../api/errors.ts';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import type { Item } from '../../data/useFirestore.ts';
import { useOnline } from '../../data/useOnline.ts';
import { t } from '../../i18n/index.ts';
import type { AdminWaiting } from '../../org/adminWaiting.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { useSwapActions } from '../../swaps/useSwapActions.ts';
import styles from './dashboard.module.css';
import { ConfirmSheet, WaitingItem, type Asked, type WaitingRow } from './WaitingRows.tsx';

/** The first rows shown; "show all" opens the rest in place. */
const FIRST_ROWS = 3;

type DecideAnswer = Answer<object, 'NOT_PENDING'>;
type OnToast = (text: string) => void;
type Names = { names: Map<string, string>; categories: Item<Category>[] };

function useAsked() {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  return { asked, setAsked, swapError, setSwapError };
}

function useDecider(waiting: AdminWaiting, onToast: OnToast) {
  const { orgId } = useOrg();
  const asked = useAsked();
  // Both answers stay busy until the list shows them, then the sheet closes.
  const watched = [waiting.joins, waiting.swaps];
  const joinAction = useAction(watched);
  const swapActions = useSwapActions(watched);
  const isBusy = joinAction.isBusy || swapActions.busyId !== null;
  return { ...asked, orgId, onToast, joinAction, swapActions, isBusy };
}

type Decider = ReturnType<typeof useDecider>;

const close = (decider: Decider) => (): void => {
  decider.setAsked(null);
  decider.setSwapError(null);
  decider.joinAction.clearError();
};

function decideJoin(decider: Decider, asked: Extract<Asked, { kind: 'join' }>): void {
  const { approve } = asked;
  const name = asked.item.data.displayName;
  const input = { memberId: asked.item.id, decision: approve ? 'approve' : 'decline' };
  decider.joinAction.run(
    () => call<DecideAnswer>('decideJoinRequest', input, { orgId: decider.orgId }),
    () => {
      decider.setAsked(null);
      decider.onToast(
        t(approve ? 'members.pending.approved' : 'members.pending.declined', { name }),
      );
    },
  );
}

function decideSwap(decider: Decider, asked: Extract<Asked, { kind: 'swap' }>): void {
  const { approve } = asked;
  decider.setSwapError(null);
  void decider.swapActions.decide(asked.item.id, approve).then((result) => {
    if (result.ok) {
      decider.setAsked(null);
      decider.onToast(t(approve ? 'swaps.toast.approved' : 'swaps.toast.rejected'));
    } else
      decider.setSwapError('side' in result ? t('swaps.approvalFailed') : errorText(result.code));
  });
}

const confirm = (decider: Decider) => (): void => {
  const { asked } = decider;
  if (asked === null) return;
  if (asked.kind === 'join') decideJoin(decider, asked);
  else decideSwap(decider, asked);
};

const errorOf = ({ asked, joinAction, swapError }: Decider): string | null =>
  asked?.kind === 'join' && joinAction.errorCode !== null
    ? errorText(joinAction.errorCode)
    : swapError;

const rowsOf = (waiting: AdminWaiting): WaitingRow[] =>
  [
    ...waiting.swaps.map((item) => ({ kind: 'swap' as const, at: item.data.createdAt, item })),
    ...waiting.joins.map((item) => ({ kind: 'join' as const, at: item.data.joinedAt, item })),
  ].sort((a, b) => a.at - b.at);

type ListProps = Names & { rows: WaitingRow[]; isBusy: boolean; onAsk: (asked: Asked) => void };

function RowList({ rows, isBusy, ...shared }: ListProps) {
  const { org } = useOrg();
  const isOnline = useOnline();
  const rowProps = { ...shared, timeZone: org.timezone, isBusy: isBusy || !isOnline };
  return (
    <ul className={styles.rows}>
      {rows.map((row) => (
        <WaitingItem key={`${row.kind}-${row.item.id}`} row={row} {...rowProps} />
      ))}
    </ul>
  );
}

function ShowAll({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <Button variant="compact" onClick={onClick}>
      {t('dashboard.showAll', { count })}
    </Button>
  );
}

function WaitingList(props: ListProps) {
  const [isAll, setIsAll] = useState(false);
  const showAll = (): void => {
    setIsAll(true);
  };
  const { rows } = props;
  return (
    <>
      <RowList {...props} rows={isAll ? rows : rows.slice(0, FIRST_ROWS)} />
      {!isAll && rows.length > FIRST_ROWS && <ShowAll count={rows.length} onClick={showAll} />}
    </>
  );
}

function Confirm({ decider, asked }: { decider: Decider; asked: Asked }) {
  return (
    <ConfirmSheet
      asked={asked}
      isBusy={decider.isBusy}
      error={errorOf(decider)}
      onConfirm={confirm(decider)}
      onClose={close(decider)}
    />
  );
}

type CardProps = Names & { waiting: AdminWaiting; onToast: OnToast };

/** With nothing waiting the card is left out, so the page opens on the periods. */
export function WaitingCard({ waiting, onToast, ...names }: CardProps): React.JSX.Element | null {
  const decider = useDecider(waiting, onToast);
  const rows = rowsOf(waiting);
  // The sheet of the last answered row stays until it closes, so the card does too.
  if (rows.length === 0 && decider.asked === null) return null;
  return (
    <Card gap={8}>
      <h2 className={styles.cardTitle}>{t('dashboard.waiting', { count: rows.length })}</h2>
      <WaitingList {...names} rows={rows} isBusy={decider.isBusy} onAsk={decider.setAsked} />
      {decider.asked !== null && <Confirm decider={decider} asked={decider.asked} />}
    </Card>
  );
}
