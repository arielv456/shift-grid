// The status card in a `rounds` stage (design: M02-Home "your turn", "waiting for turn"). A parallel
// round is an open stage with the round's cap. In turns: the member's own turn (TurnCard), their place in
// line with who picks now and when to expect it, and the states around them (the order not drawn yet, no
// turn left, every round over). The server decides every pick.
import {
  isFinished,
  isTurnRunning,
  parallelRound,
  parseMember,
  roundCap,
  turnMemberId,
  turnQueue,
  type RoundState,
  type RoundsStage,
  type TurnQueue,
  wallClock,
} from '@shift-grid/rules';
import { Card } from '../components/Card.tsx';
import { useDocument } from '../data/useFirestore.ts';
import { useNow } from '../data/useNow.ts';
import { isolate, t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import styles from './member.module.css';
import { OpenCard, TextCard, type OpenStage } from './StatusParts.tsx';
import { dayAndTime } from './shiftText.ts';
import { TimeLine } from './TimeLine.tsx';
import { TurnCard, type OnToast } from './TurnCard.tsx';
import { useIsPast } from './TurnClock.tsx';
import type { MemberPeriodData } from './useMemberPeriod.ts';

/** The display name of the member picking now, once it is read. */
function usePickingName(memberId: string | null | undefined): string | null {
  const { orgId } = useOrg();
  const picking = useDocument(memberId ? `orgs/${orgId}/members/${memberId}` : null, parseMember);
  return picking.status === 'ready' ? (picking.data?.displayName ?? null) : null;
}

function expectedText(queue: TurnQueue, name: string | null, now: number, timeZone: string) {
  const expected = dayAndTime(queue.expectedAt, timeZone);
  // The design gives only the time when the turn is expected today (M02-Home "waiting for turn").
  const isToday = wallClock(queue.expectedAt, timeZone).date === wallClock(now, timeZone).date;
  if (name === null) return t(isToday ? 'home.turn.expectedToday' : 'home.turn.expected', expected);
  return t(isToday ? 'home.turn.expectedAfterToday' : 'home.turn.expectedAfter', {
    ...expected,
    name: isolate(name),
  });
}

function drawnText(stage: RoundsStage, timeZone: string): string {
  const drawn = dayAndTime(stage.startsAt, timeZone);
  return stage.params.order === 'rotation'
    ? t('home.turn.rotation', drawn)
    : t('home.turn.lottery', drawn);
}

type WaitingProps = { stage: RoundsStage; state: RoundState; now: number };

function WaitingCard({ stage, state, now }: WaitingProps): React.JSX.Element {
  const { org, membership } = useOrg();
  const queue = turnQueue(stage, state, membership.memberId, now, org.timezone);
  const name = usePickingName(queue?.currentMemberId);
  if (queue === null) return <NoTurnLeft stage={stage} />;
  return (
    <Card gap={14}>
      <h2 className={styles.headline}>{t('home.turn.place', { place: queue.place })}</h2>
      <p className={styles.body}>{expectedText(queue, name, now, org.timezone)}</p>
      <TimeLine>{drawnText(stage, org.timezone)}</TimeLine>
    </Card>
  );
}

/** No turn left in this stage: the rest of it opens to everyone once every round has ended. */
function NoTurnLeft({ stage }: { stage: RoundsStage }) {
  const { org } = useOrg();
  const text = t('home.turn.doneText', dayAndTime(stage.endsAt, org.timezone));
  return <TextCard title={t('home.turn.doneTitle')} text={text} />;
}

function DrawingCard() {
  return <TextCard title={t('home.turn.drawingTitle')} text={t('home.turn.drawingText')} />;
}

/** The rounds stage as an open stage: with the parallel round's cap, or after every turn is over. */
const openStage = (stage: RoundsStage, cap: number | null): OpenStage => ({
  kind: 'open',
  stageId: stage.id,
  cap,
  endsAt: stage.endsAt,
});

type Props = { data: MemberPeriodData; stage: RoundsStage; onToast: OnToast };

/** Which card a turns stage shows to this member now. */
function TurnsCard({ data, stage, onToast }: Props): React.JSX.Element {
  const { memberId } = useOrg().membership;
  const now = useNow();
  const state = data.round;
  // The page clock ticks every 30 s; the turn card gives way the very moment the turn ends.
  const isOver = useIsPast(state?.turnEndsAt ?? null, now);
  if (state === null) return <DrawingCard />;
  if (isFinished(state, stage.params))
    return <OpenCard data={data} stage={openStage(stage, null)} />;
  const isMine = turnMemberId(state, stage.params) === memberId;
  if (isMine && state.turnEndsAt !== null && !isOver && isTurnRunning(state, now)) {
    const turn = { data, stage, state, onToast };
    return <TurnCard {...turn} endsAt={state.turnEndsAt} />;
  }
  return <WaitingCard stage={stage} state={state} now={now} />;
}

export function RoundsCard(props: Props): React.JSX.Element {
  const { stage } = props;
  const now = useNow();
  if (stage.params.mode === 'turns') return <TurnsCard {...props} />;
  const cap = roundCap(stage.params, parallelRound(stage, now));
  return <OpenCard data={props.data} stage={openStage(stage, cap)} />;
}
