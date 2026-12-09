// M05 "requests", for admins: a swap waiting for their approval. Approve or reject; the server checks
// both sides again, and a side that no longer fits says so.
import { parseMember, type SwapDoc } from '@shift-grid/rules';
import { errorText } from '../api/errors.ts';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { InlineError } from '../components/States.tsx';
import { useDocument } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import type { CardProps } from './RequestCards.tsx';
import { nameOn, shiftById, swapLine } from './swapCheck.ts';
import styles from './swaps.module.css';
import { useSwapCall, type FailedAnswer } from './useSwapActions.ts';

/** A taker waiting for approval holds no shift yet, so their name comes from the member document. */
function useTakerName(takenBy: string | null): string {
  const { orgId } = useOrg();
  const taker = useDocument(takenBy ? `orgs/${orgId}/members/${takenBy}` : null, parseMember);
  return taker.status === 'ready' ? (taker.data?.displayName ?? '') : '';
}

function approvalTitle(swap: SwapDoc, data: MemberPeriodData, takerName: string): string {
  const from = nameOn(data, swap.from.shiftId, swap.from.memberId);
  if (swap.type === 'exchange' && swap.to) {
    return t('swaps.approvalExchange', {
      from,
      to: nameOn(data, swap.to.shiftId, swap.to.memberId),
    });
  }
  if (takerName) return t('swaps.approvalTake', { from, taker: takerName });
  return t('swaps.approvalGiveaway', { from });
}

const decideFailText = (answer: FailedAnswer): string =>
  'side' in answer ? t('swaps.approvalFailed') : errorText(answer.code);

function useDecide({ item, context }: CardProps) {
  const call = useSwapCall(context.data, decideFailText);
  const decide = (approve: boolean) => (): void => {
    call.send(context.actions.decide(item.id, approve), () => {
      context.onToast(t(approve ? 'swaps.toast.approved' : 'swaps.toast.rejected'));
    });
  };
  return { error: call.error, decide };
}

export function ApprovalCard({ item, context }: CardProps): React.JSX.Element | null {
  const takerName = useTakerName(item.data.takenBy);
  const { error, decide } = useDecide({ item, context });
  if (!shiftById(context.data, item.data.from.shiftId)) return null;
  return (
    <Card as="article">
      <h3 className={styles.cardTitle}>{approvalTitle(item.data, context.data, takerName)}</h3>
      <p className={styles.meta}>{swapLine(item.data, context.data)}</p>
      {error && <InlineError>{error}</InlineError>}
      <DecideButtons item={item} context={context} decide={decide} />
    </Card>
  );
}

type DecideProps = CardProps & { decide: (approve: boolean) => () => void };

function DecideButtons({ item, context, decide }: DecideProps): React.JSX.Element {
  const isBusy = context.actions.busyId === item.id;
  const isOff = !context.isOnline;
  return (
    <div className={styles.actions}>
      <Button disabled={isOff} busy={isBusy} onClick={decide(true)}>
        {t('swaps.approve')}
      </Button>
      <Button variant="secondary" disabled={isOff} busy={isBusy} onClick={decide(false)}>
        {t('swaps.reject')}
      </Button>
    </div>
  );
}
