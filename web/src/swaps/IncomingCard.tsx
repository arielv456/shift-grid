// M05 "requests": an exchange offered to the member. Accept or decline, with the pre-check of their
// own side and the other side's phone.
import type { ShiftDoc, SwapDoc } from '@shift-grid/rules';
import { Check, CircleAlert } from 'lucide-react';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Marked, ShiftDate } from '../components/DatedShift.tsx';
import { InlineError } from '../components/States.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { dayAndTime, shiftText } from '../member/shiftText.ts';
import type { MemberPeriodData } from '../member/useMemberPeriod.ts';
import { useOrg } from '../org/OrgContext.ts';
import { SIZE } from '../theme/tokens.ts';
import type { CardProps } from './RequestCards.tsx';
import { nameOn, shiftById } from './swapCheck.ts';
import styles from './swaps.module.css';
import { useSwapCall, type DoneAnswer } from './useSwapActions.ts';
import { useOwnSide, type Refused } from './useOwnSide.ts';
import { useSwapContacts } from './useSwaps.ts';

/** The member's shift and the one they would get, with the other member's name. */
function sidesOf(swap: SwapDoc, data: MemberPeriodData) {
  const mine = swap.to ? shiftById(data, swap.to.shiftId) : undefined;
  const theirs = shiftById(data, swap.from.shiftId);
  if (!mine || !theirs) return null;
  return { mine, theirs, name: nameOn(data, swap.from.shiftId, swap.from.memberId) };
}

export function IncomingCard({ item, context }: CardProps): React.JSX.Element | null {
  const check = useOwnSide(context);
  const sides = sidesOf(item.data, context.data);
  if (!sides) return null;
  const refusal = check(sides.mine, sides.theirs, item.data.from.memberId);
  return (
    <Card as="article">
      <h3 className={styles.cardTitle}>{t('swaps.incomingTitle', { name: sides.name })}</h3>
      <Sides mine={sides.mine} theirs={sides.theirs} data={context.data} />
      <Verdict refusal={refusal} />
      <PhoneLine item={item} name={sides.name} />
      <Answering item={item} context={context} canAccept={refusal === null} />
    </Card>
  );
}

type SideProps = { label: string; shift: ShiftDoc; data: MemberPeriodData; isMine: boolean };

/** One side of the exchange as a dated row; the member's own shift under the highlighter. */
function SideRow({ label, shift, data, isMine }: SideProps): React.JSX.Element {
  const text = shiftText(shift, data);
  return (
    <li className={styles.side}>
      <ShiftDate date={shift.date} />
      <span className={styles.sideText}>
        <span className={styles.sideLabel}>{label}</span>
        {isMine ? <Marked>{text.title}</Marked> : <b>{text.title}</b>}
        {text.detail !== '' && <span className={styles.sideLabel}>{text.detail}</span>}
      </span>
    </li>
  );
}

type SidesProps = { mine: Item<ShiftDoc>; theirs: Item<ShiftDoc>; data: MemberPeriodData };

function Sides({ mine, theirs, data }: SidesProps): React.JSX.Element {
  return (
    <ul className={styles.sides}>
      <SideRow label={t('swaps.yourShift')} shift={mine.data} data={data} isMine />
      <SideRow label={t('swaps.youGet')} shift={theirs.data} data={data} isMine={false} />
    </ul>
  );
}

function Verdict({ refusal }: { refusal: Refused }): React.JSX.Element {
  const Icon = refusal ? CircleAlert : Check;
  return (
    <p className={[styles.verdict, refusal ? styles.warn : styles.ok].join(' ')}>
      <Icon size={SIZE.icon} aria-hidden="true" />
      {refusal ? refusal.text : t('swaps.fits')}
    </p>
  );
}

function PhoneLine({ item, name }: { item: Item<SwapDoc>; name: string }): React.JSX.Element {
  const { org } = useOrg();
  const phone = useSwapContacts(item.id)?.from;
  const until = t('swaps.until', dayAndTime(item.data.expiresAt, org.timezone));
  // One fact per line, no middle dots.
  return (
    <>
      {phone && <p className={styles.meta}>{t('swaps.phone', { name, phone })}</p>}
      <p className={styles.meta}>{until}</p>
    </>
  );
}

function answerToast(accept: boolean, status: DoneAnswer['status']): string {
  if (!accept) return t('swaps.toast.declined');
  return t(status === 'pendingAdmin' ? 'swaps.toast.waiting' : 'swaps.toast.done');
}

function useAnswer({ item, context }: CardProps) {
  const call = useSwapCall(context.data);
  const answer = (accept: boolean) => (): void => {
    call.send(context.actions.answer(item.id, accept), (result) => {
      context.onToast(answerToast(accept, result.status));
    });
  };
  return { error: call.error, answer };
}

type AnsweringProps = CardProps & { canAccept: boolean };

function Answering({ item, context, canAccept }: AnsweringProps): React.JSX.Element {
  const { error, answer } = useAnswer({ item, context });
  const isOff = context.actions.busyId === item.id || !context.isOnline;
  return (
    <>
      {error && <InlineError>{error}</InlineError>}
      <AnswerButtons answer={answer} isOff={isOff} canAccept={canAccept} />
    </>
  );
}

type AnswerProps = { answer: (accept: boolean) => () => void; isOff: boolean; canAccept: boolean };

function AnswerButtons({ answer, isOff, canAccept }: AnswerProps): React.JSX.Element {
  return (
    <div className={styles.actions}>
      {/* Their own side fails: the server would refuse it, so only "decline" is left (: the line above says why). */}
      <Button disabled={isOff || !canAccept} onClick={answer(true)}>
        {t('swaps.accept')}
      </Button>
      <Button variant="secondary" disabled={isOff} onClick={answer(false)}>
        {t('swaps.decline')}
      </Button>
    </div>
  );
}
