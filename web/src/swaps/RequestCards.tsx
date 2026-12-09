// M05 "requests": what the swap cards share, and the card of one of the member's own swaps that is still
// live (withdraw). An exchange offered to the member is in IncomingCard, an admin's approval in
// ApprovalCard.
import { LIVE_SWAP_STATUSES, type SwapDoc } from '@shift-grid/rules';
import { errorText } from '../api/errors.ts';
import { Button } from '../components/Button.tsx';
import { Card, Chip } from '../components/Card.tsx';
import { InlineError } from '../components/States.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { nameOn, shiftById, swapLine } from './swapCheck.ts';
import styles from './swaps.module.css';
import { useSwapCall, type SwapActions } from './useSwapActions.ts';
import { useSwapContacts } from './useSwaps.ts';

export type RequestContext = {
  data: MemberPeriodData;
  now: number;
  actions: SwapActions;
  isOnline: boolean;
  onToast: (text: string) => void;
};

export type CardProps = { item: Item<SwapDoc>; context: RequestContext };

/** The card's title, from where the member stands in the swap. */
function ownTitle(swap: SwapDoc, memberId: string, data: MemberPeriodData): string {
  const isFrom = swap.from.memberId === memberId;
  const fromName = nameOn(data, swap.from.shiftId, swap.from.memberId);
  if (swap.type === 'exchange') {
    return isFrom
      ? t('swaps.offerTo', { name: swap.to ? nameOn(data, swap.to.shiftId, swap.to.memberId) : '' })
      : t('swaps.exchangeWith', { name: fromName });
  }
  if (!isFrom) return t('swaps.myTake', { name: fromName });
  return swap.status === 'open' ? t('swaps.givenAway') : t('swaps.givenAwayTaken');
}

export function OwnCard({ item, context }: CardProps): React.JSX.Element | null {
  const { membership } = useOrg();
  const swap = item.data;
  if (!shiftById(context.data, swap.from.shiftId)) return null;
  const isFrom = swap.from.memberId === membership.memberId;
  return (
    <Card as="article">
      <OwnHead swap={swap} data={context.data} />
      <p className={styles.meta}>{swapLine(swap, context.data)}</p>
      <OtherPhone item={item} isFrom={isFrom} />
      <Withdraw item={item} context={context} isFrom={isFrom} />
    </Card>
  );
}

function OwnHead({ swap, data }: { swap: SwapDoc; data: MemberPeriodData }): React.JSX.Element {
  const { membership } = useOrg();
  const isOpenOffer = swap.status === 'open';
  return (
    <div className={styles.titleRow}>
      <h3 className={styles.cardTitle}>{ownTitle(swap, membership.memberId, data)}</h3>
      <Chip tone={isOpenOffer && swap.type === 'giveaway' ? 'neutral' : 'warn'}>
        {t(isOpenOffer ? `swaps.status.open_${swap.type}` : 'swaps.status.pendingAdmin')}
      </Chip>
    </div>
  );
}

type SideProps = { item: Item<SwapDoc>; isFrom: boolean };

function OtherPhone({ item, isFrom }: SideProps): React.JSX.Element | null {
  const contacts = useSwapContacts(item.id);
  const phone = isFrom ? contacts?.to : contacts?.from;
  return phone ? <p className={styles.meta}>{t('swaps.otherPhone', { phone })}</p> : null;
}

function useWithdraw({ item, context }: CardProps) {
  const call = useSwapCall(context.data, (answer) => errorText(answer.code));
  const withdraw = (): void => {
    call.send(context.actions.cancel(item.id), () => {
      context.onToast(t('swaps.toast.withdrawn'));
    });
  };
  return { error: call.error, withdraw };
}

function Withdraw({ item, context, isFrom }: CardProps & SideProps): React.JSX.Element {
  const { error, withdraw } = useWithdraw({ item, context });
  const canWithdraw = isFrom && LIVE_SWAP_STATUSES.includes(item.data.status);
  return (
    <>
      {error && <InlineError>{error}</InlineError>}
      {canWithdraw && <WithdrawButton item={item} context={context} onClick={withdraw} />}
    </>
  );
}

function WithdrawButton(props: CardProps & { onClick: () => void }): React.JSX.Element {
  const { item, context } = props;
  return (
    <span className={styles.start}>
      <Button
        variant="compact"
        disabled={!context.isOnline}
        busy={context.actions.busyId === item.id}
        onClick={props.onClick}
      >
        {t('swaps.withdraw')}
      </Button>
    </span>
  );
}
