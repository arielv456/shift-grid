// A shift that is not the member's: confirm a free one ("pick this shift?"), or read why it can't be
// picked with a way on. The server's answer decides: a place taken a second ago becomes "someone took
// the place just now", a rule refusal shows that rule, and a failure keeps the sheet open with "try again".
import { CHECK_CODES, type BoardStatus, type Picking, type ShiftDoc } from '@shift-grid/rules';
import { useState } from 'react';
import { ErrorLine } from '../api/ErrorLine.tsx';
import { Sheet } from '../components/Sheet.tsx';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import shared from '../org/org.module.css';
import { reasonText, type ReasonText, type Refusal } from './reasons.ts';
import { fullLine } from './shiftText.ts';
import type { PickAnswer, ShiftContext } from './useShiftActions.ts';

type Props = {
  item: Item<ShiftDoc>;
  /**
   * The shift's live status. It turns to `mine` while the member's own pick is still answering (the
   * listener can be faster than the call); the sheet then keeps its "saving" state until the answer.
   */
  status: BoardStatus;
  picking: Picking;
  context: ShiftContext;
  onClose: () => void;
  onPicked: () => void;
  onShowAvailable: () => void;
};

/** What the server said, when it changes what the sheet shows. */
type Outcome =
  | { kind: 'taken' }
  | { kind: 'refused'; refusal: Refusal; isChanged: boolean }
  | { kind: 'failed'; code: string };

const isRuleCode = (code: string): boolean => (CHECK_CODES as readonly string[]).includes(code);

function outcomeOf(answer: Extract<PickAnswer, { ok: false }>): Outcome {
  if (answer.code === 'FULL') return { kind: 'taken' };
  if (!isRuleCode(answer.code)) return { kind: 'failed', code: answer.code };
  const refusal = { code: answer.code, ruleId: answer.ruleId, params: answer.params ?? {} };
  return { kind: 'refused', refusal, isChanged: answer.configChanged === true };
}

/** The refusal to show: the server's answer, or the board's own check of a blocked shift. */
function refusalOf(outcome: Outcome | null, status: BoardStatus): Refusal | null {
  if (outcome?.kind === 'refused') return outcome.refusal;
  return status.kind === 'blocked' ? status.failure : null;
}

/** How many more shifts the stage's cap leaves the member (`perMemberCap`); null without a cap. */
function capLeft(picking: Picking, context: ShiftContext): number | null {
  if (!picking.open || picking.cap === null) return null;
  const fromStage = context.data.held.filter((held) => held.stageId === picking.stageId).length;
  return Math.max(0, picking.cap - fromStage);
}

function reload(): void {
  window.location.reload();
}

export function PickSheet(props: Props): React.JSX.Element {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const line = fullLine(props.item.data, props.context.data);
  if (outcome?.kind === 'taken') return <TakenSheet line={line} onClose={props.onClose} />;
  const refusal = refusalOf(outcome, props.status);
  if (refusal !== null || props.status.kind === 'full') {
    return <CantPick {...props} line={line} refusal={refusal} outcome={outcome} />;
  }
  return <ConfirmPick {...props} line={line} outcome={outcome} setOutcome={setOutcome} />;
}

function TakenSheet({ line, onClose }: { line: string; onClose: () => void }): React.JSX.Element {
  return (
    <Sheet
      opened
      onClose={onClose}
      title={t('board.takenTitle')}
      line={line}
      text={t('board.takenText')}
      primary={{ label: t('board.toBoard'), onClick: onClose }}
    />
  );
}

type CantProps = Props & { line: string; refusal: Refusal | null; outcome: Outcome | null };

const cantPickOf = (reason: ReasonText | null, props: CantProps) => ({
  title: reason?.title ?? t('board.title.FULL'),
  text: reason?.text ?? t('board.fullText'),
  primary: { label: t('board.showAvailable'), onClick: props.onShowAvailable },
  secondary: { label: t('shift.close'), onClick: props.onClose },
});

function CantPick(props: CantProps): React.JSX.Element {
  const { org } = useOrg();
  const { refusal, context } = props;
  const reason = refusal ? reasonText(refusal, context.data, org.timezone) : null;
  return (
    <Sheet opened onClose={props.onClose} line={props.line} {...cantPickOf(reason, props)}>
      <ChangedNote outcome={props.outcome} />
    </Sheet>
  );
}

function ChangedNote({ outcome }: { outcome: Outcome | null }): React.JSX.Element | null {
  if (outcome?.kind !== 'refused' || !outcome.isChanged) return null;
  return <p className={shared.muted}>{t('board.changed')}</p>;
}

type ConfirmProps = Props & {
  line: string;
  outcome: Outcome | null;
  setOutcome: (outcome: Outcome | null) => void;
};

const pickerOf =
  ({ item, context, onPicked, setOutcome }: ConfirmProps) =>
  (): void => {
    setOutcome(null);
    void context.actions.pick(item.id).then((answer) => {
      if (answer.ok) onPicked();
      else setOutcome(outcomeOf(answer));
    });
  };

function pickLabel(isBusy: boolean, outcome: Outcome | null): string {
  if (isBusy) return t('state.saving');
  return outcome?.kind === 'failed' ? t('state.retry') : t('board.pick');
}

function pickButton(props: ConfirmProps) {
  const { item, status, context, outcome } = props;
  // An old build can only be refreshed; repeating the pick would fail the same way.
  if (outcome?.kind === 'failed' && outcome.code === 'STALE_CLIENT') {
    return { label: t('state.refresh'), onClick: reload };
  }
  const isBusy = context.actions.busyShiftId === item.id;
  const disabled = !context.isOnline || status.kind === 'mine';
  return { label: pickLabel(isBusy, outcome), onClick: pickerOf(props), busy: isBusy, disabled };
}

const confirmPickOf = (props: ConfirmProps) => ({
  title: t('board.pickTitle'),
  line: props.line,
  text: t('board.pickText'),
  primary: pickButton(props),
  secondary: { label: t('board.back'), onClick: props.onClose },
});

function ConfirmPick(props: ConfirmProps): React.JSX.Element {
  const left = capLeft(props.picking, props.context);
  const { outcome } = props;
  return (
    <Sheet opened onClose={props.onClose} {...confirmPickOf(props)}>
      {left !== null && <p className={shared.muted}>{t('board.capLeft', { left })}</p>}
      <ErrorLine code={outcome?.kind === 'failed' ? outcome.code : null} />
    </Sheet>
  );
}
