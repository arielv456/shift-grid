// M05 "open shifts": giveaways other members posted. Each one the member could take shows "take",
// which asks once more before the server checks it again; one they cannot take says why. The giver's
// phone is not here: it reaches the taker only once they take it.
import { type ShiftDoc, type SwapDoc } from '@shift-grid/rules';
import { Inbox, Lock } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../components/Button.tsx';
import { EmptyState } from '../components/States.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { fullLine, shiftText, type ShiftText } from '../member/shiftText.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import { ConfirmSheet, type Step } from './ConfirmSheet.tsx';
import type { RequestContext } from './RequestCards.tsx';
import { nameOn, shiftById } from './swapCheck.ts';
import styles from './swaps.module.css';
import { useSwapCall } from './useSwapActions.ts';
import { useOwnSide, type Refused } from './useOwnSide.ts';

type Offer = { swap: Item<SwapDoc>; shift: Item<ShiftDoc> };
type OnTake = (offer: Offer) => void;
type TakeProps = { offer: Offer; context: RequestContext; onClose: () => void };

function TakeSheet({ offer, context, onClose }: TakeProps): React.JSX.Element {
  const step = useTaking({ offer, context, onClose });
  return (
    <ConfirmSheet
      name="take"
      step={step}
      line={fullLine(offer.shift.data, context.data)}
      isOnline={context.isOnline}
      onClose={onClose}
    />
  );
}

function useTaking({ offer, context, onClose }: TakeProps): Step {
  const { actions, onToast } = context;
  const call = useSwapCall(context.data);
  const run = (): void => {
    call.send(actions.take(offer.swap.id), (result) => {
      onClose();
      onToast(
        t(result.status === 'pendingAdmin' ? 'swaps.toast.takeWaiting' : 'swaps.toast.taken'),
      );
    });
  };
  return { isBusy: actions.busyId === offer.swap.id, error: call.error, run };
}

type OpenTabProps = { open: Item<SwapDoc>[]; context: RequestContext };

export function OpenTab({ open, context }: OpenTabProps): React.JSX.Element {
  const { membership } = useOrg();
  const [taking, setTaking] = useState<Offer | null>(null);
  const offers = offersOf(open, context, membership.memberId);
  const close = (): void => {
    setTaking(null);
  };
  return (
    <div className={styles.stack}>
      <p className={styles.intro}>{t('swaps.openIntro')}</p>
      <OfferGrid offers={offers} context={context} onTake={setTaking} />
      {taking && <TakeSheet offer={taking} context={context} onClose={close} />}
    </div>
  );
}

/** Other members' giveaways of shifts still ahead, soonest first. */
function offersOf(open: Item<SwapDoc>[], context: RequestContext, memberId: string): Offer[] {
  const { data, now } = context;
  return open
    .filter((swap) => swap.data.from.memberId !== memberId)
    .flatMap((swap) => {
      const shift = shiftById(data, swap.data.from.shiftId);
      return shift && shift.data.startsAt > now ? [{ swap, shift }] : [];
    })
    .sort((a, b) => a.shift.data.startsAt - b.shift.data.startsAt);
}

type GridProps = { offers: Offer[]; context: RequestContext; onTake: OnTake };

function OfferGrid({ offers, context, onTake }: GridProps): React.JSX.Element {
  return (
    <>
      {offers.length === 0 && <NoOffers />}
      <div className={styles.grid}>
        {offers.map((offer) => (
          <OfferCard key={offer.swap.id} offer={offer} context={context} onTake={onTake} />
        ))}
      </div>
    </>
  );
}

function NoOffers(): React.JSX.Element {
  return (
    <EmptyState
      icon={<Inbox size={SIZE.iconState} aria-hidden="true" />}
      title={t('swaps.openEmptyTitle')}
      text={t('swaps.openEmptyText')}
    />
  );
}

type OfferProps = { offer: Offer; context: RequestContext; onTake: OnTake };

function OfferCard({ offer, context, onTake }: OfferProps): React.JSX.Element {
  const { swap, shift } = offer;
  const text = shiftText(shift.data, context.data);
  const refusal = useOwnSide(context)(null, shift, swap.data.from.memberId);
  return (
    <article className={[styles.offer, refusal ? styles.offerOff : ''].join(' ')}>
      <span className={styles.offerMain}>
        <span className={styles.offerTitle}>{`${text.day}, ${text.category}`}</span>
        <span>{[text.time, text.detail].filter(Boolean).join(', ')}</span>
        <OfferNote refusal={refusal} swap={swap.data} data={context.data} />
      </span>
      {!refusal && <TakeButton offer={offer} text={text} onTake={onTake} />}
    </article>
  );
}

type NoteProps = { refusal: Refused; swap: SwapDoc; data: MemberPeriodData };

function OfferNote({ refusal, swap, data }: NoteProps): React.JSX.Element {
  if (!refusal) {
    const giver = nameOn(data, swap.from.shiftId, swap.from.memberId);
    return <span className={styles.subtle}>{t('swaps.givenBy', { name: giver })}</span>;
  }
  return (
    <>
      <span className={styles.lock}>
        <Lock size={SIZE.iconSmall} aria-hidden="true" />
        {refusal.chip}
      </span>
      <span className={styles.subtle}>{refusal.text}</span>
    </>
  );
}

type TakeButtonProps = { offer: Offer; text: ShiftText; onTake: OnTake };

function TakeButton({ offer, text, onTake }: TakeButtonProps): React.JSX.Element {
  return (
    <Button
      variant="compactPrimary"
      aria-label={t('swaps.takeNamed', { shift: `${text.day} ${text.title}` })}
      onClick={() => {
        onTake(offer);
      }}
    >
      {t('swaps.take')}
    </Button>
  );
}
