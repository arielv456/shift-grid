// The member's own turn in a turns stage (design: M02-Home "your turn"): the countdown, the round and
// picks left, the quota list, the way to the board, and "give up the turn". The server decides every pick.
import type { RoundState, RoundsStage } from '@shift-grid/rules';
import { call } from '../api/call.ts';
import { ErrorLine } from '../api/ErrorLine.tsx';
import { useAction, type Action } from '../api/useAction.ts';
import { Button, ButtonLink } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useOpen } from '../components/useOpen.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import styles from './member.module.css';
import { QuotaList } from './StatusParts.tsx';
import { Countdown } from './TurnClock.tsx';
import type { MemberPeriodData } from './useMemberPeriod.ts';

/** Shows a short confirmation or the failure under the card (the home screen's toast). */
export type OnToast = (text: string) => void;

export type TurnProps = {
  data: MemberPeriodData;
  stage: RoundsStage;
  state: RoundState;
  endsAt: number;
  onToast: OnToast;
};

export function TurnCard(props: TurnProps): React.JSX.Element {
  return (
    <Card gap={14}>
      <h2 className={styles.headline}>{t('home.turn.title')}</h2>
      <Countdown endsAt={props.endsAt} params={props.stage.params} />
      <TurnLine stage={props.stage} state={props.state} />
      <QuotaList data={props.data} />
      <TurnActions {...props} />
    </Card>
  );
}

function TurnLine({ stage, state }: { stage: RoundsStage; state: RoundState }) {
  const left = state.turnAllowance - state.picksThisTurn;
  const text = t('home.turn.sub', { round: state.round, rounds: stage.params.rounds, left });
  return <p className={styles.body}>{text}</p>;
}

function TurnActions(turn: TurnProps) {
  const { orgId } = useOrg();
  const giving = useOpen();
  return (
    <>
      <ButtonLink to={`/o/${orgId}/board?filter=available`} variant="primary" fullWidth>
        {t('home.cta')}
      </ButtonLink>
      <Button variant="secondary" fullWidth onClick={giving.open}>
        {t('home.turn.giveUp')}
      </Button>
      <GiveUpSheet turn={turn} opened={giving.isOpen} onClose={giving.close} />
    </>
  );
}

type GiveUpProps = { turn: TurnProps; opened: boolean; onClose: () => void };

function useGiveUp({ turn, onClose }: GiveUpProps) {
  const { orgId } = useOrg();
  // The round's live state: the sheet stays open, saving, until it shows the turn has moved on.
  const action = useAction([turn.state]);
  const input = { periodId: turn.data.periodId, stageId: turn.stage.id };
  const giveUp = (): void => {
    action.run(
      () => call('giveUpTurn', input, { orgId }),
      () => {
        onClose();
        turn.onToast(t('home.turn.givenUp'));
      },
    );
  };
  return { action, giveUp };
}

const giveUpButton = (action: Action, onClick: () => void) => ({
  label: action.isBusy ? t('state.saving') : t('home.turn.giveUp'),
  danger: true,
  busy: action.isBusy,
  onClick,
});

const giveUpText = ({ state, stage }: TurnProps): string =>
  t(state.round >= stage.params.rounds ? 'home.turn.giveUpTextLast' : 'home.turn.giveUpText');

function GiveUpSheet(props: GiveUpProps): React.JSX.Element {
  const { action, giveUp } = useGiveUp(props);
  return (
    <Sheet
      opened={props.opened || action.isBusy}
      onClose={props.onClose}
      title={t('home.turn.giveUpTitle')}
      text={giveUpText(props.turn)}
      primary={giveUpButton(action, giveUp)}
      secondary={{ label: t('home.turn.keep'), onClick: props.onClose }}
    >
      <ErrorLine code={action.errorCode} />
    </Sheet>
  );
}
