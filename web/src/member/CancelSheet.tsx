// The member's own shift: cancel it while the stage and the cutoff allow, or read why not and
// what is left: propose a swap, give it away, or the admins (M07). The server checks the same rule again.
// From the board it also offers "add to calendar"; home has its own calendar button on each shift.
import {
  selfCancelBlock,
  selfCancelUntil,
  swapWindowBlock,
  type CancelBlock,
  type ShiftDoc,
} from '@shift-grid/rules';
import { Calendar, Share2 } from 'lucide-react';
import { useState } from 'react';
import { ErrorLine } from '../api/ErrorLine.tsx';
import { AddToCalendarSheet } from '../calendar/AddToCalendarSheet.tsx';
import { OptionButton } from '../components/OptionButton.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useSheetNavigate } from '../components/useSheetNavigate.ts';
import type { Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { GiveAwaySheet } from '../swaps/GiveAwaySheet.tsx';
import { ProposeSwapOption } from '../swaps/ProposeSwapOption.tsx';
import { cancelRuleFor } from './board.ts';
import { dayAndTime, fullLine } from './shiftText.ts';
import type { ShiftContext } from './useShiftActions.ts';

type Props = {
  item: Item<ShiftDoc>;
  context: ShiftContext;
  onClose: () => void;
  /** After a cancel; the sheet has closed itself by then. */
  onCancelled: () => void;
  /** Offer "add to calendar" as well (the board's sheet). */
  isWithCalendar?: boolean;
};

type Mode = 'cancel' | 'giveAway' | 'calendar';
type OnMode = (mode: Mode) => void;

export function CancelSheet(props: Props): React.JSX.Element {
  const [mode, setMode] = useState<Mode>('cancel');
  const { item, context, onClose } = props;
  const back = (): void => {
    setMode('cancel');
  };
  if (mode === 'calendar') {
    return <AddToCalendarSheet item={item} data={context.data} now={context.now} onClose={back} />;
  }
  if (mode === 'giveAway') return <GiveAwayFrom item={item} context={context} onClose={onClose} />;
  return <CancelOrNot {...props} line={fullLine(item.data, context.data)} onMode={setMode} />;
}

type GiveProps = { item: Item<ShiftDoc>; context: ShiftContext; onClose: () => void };

function GiveAwayFrom({ item, context, onClose }: GiveProps): React.JSX.Element {
  const { orgId } = useOrg();
  const navigate = useSheetNavigate();
  const posted = (): void => {
    navigate(`/o/${orgId}/swaps`);
  };
  return <GiveAwaySheet {...context} item={item} onClose={onClose} onPosted={posted} />;
}

type MainProps = Props & { line: string; onMode: OnMode };
type SheetProps = MainProps & { canSwap: boolean };

function CancelOrNot(props: MainProps): React.JSX.Element {
  const { org } = useOrg();
  const { item, context } = props;
  const rule = cancelRuleFor(item.data, context.data, org, context.now);
  const block = selfCancelBlock(rule);
  const until = selfCancelUntil(rule);
  // The swap window closes `swapCutoffHours` before the shift, which can be earlier than the cancel
  // cutoff: past it, swapping and giving away would only be refused, so only the admins are offered.
  const canSwap =
    swapWindowBlock([item.data.startsAt], org.settings.swapCutoffHours, context.now) === null;
  if (block !== null || until === null)
    return <CantCancel {...props} canSwap={canSwap} block={block} />;
  return <ConfirmCancel {...props} canSwap={canSwap} until={until} />;
}

function blockText(block: CancelBlock, timeZone: string): string {
  if (block.code === 'CANCEL_STAGE' && block.params.at !== null) {
    return t('shift.CANCEL_STAGE_at', dayAndTime(block.params.at, timeZone));
  }
  if (block.code === 'CANCEL_CUTOFF') return t('shift.CANCEL_CUTOFF', block.params);
  return t(`shift.${block.code}`);
}

function cantCancelText(block: CancelBlock | null, canSwap: boolean, timeZone: string): string {
  const next = canSwap ? t('shift.orSwap') : t('shift.askAdmins');
  return [block ? blockText(block, timeZone) : '', next].join(' ');
}

function CantCancel(props: SheetProps & { block: CancelBlock | null }): React.JSX.Element {
  const { org } = useOrg();
  return (
    <Sheet
      opened
      onClose={props.onClose}
      title={t('shift.cantCancelTitle')}
      line={props.line}
      text={cantCancelText(props.block, props.canSwap, org.timezone)}
      secondary={{ label: t('shift.close'), onClick: props.onClose }}
    >
      <CancelOptions {...props} />
    </Sheet>
  );
}

type ConfirmProps = SheetProps & { until: number };

function useCancelling({ item, context, onClose, onCancelled }: ConfirmProps) {
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const cancel = (): void => {
    setErrorCode(null);
    void context.actions.cancel(item.id).then((answer) => {
      if (!answer.ok) {
        setErrorCode(answer.code);
        return;
      }
      onClose();
      onCancelled();
    });
  };
  return { errorCode, cancel, isBusy: context.actions.busyShiftId === item.id };
}

type Cancelling = ReturnType<typeof useCancelling>;

const confirmOf = (props: ConfirmProps, cancelling: Cancelling, timeZone: string) => ({
  title: t('shift.cancelTitle'),
  line: props.line,
  text: t('shift.cancelText', dayAndTime(props.until, timeZone)),
  primary: {
    label: cancelling.isBusy ? t('state.saving') : t('shift.cancelConfirm'),
    onClick: cancelling.cancel,
    danger: true,
    busy: cancelling.isBusy,
    disabled: !props.context.isOnline,
  },
  secondary: { label: t('shift.keep'), onClick: props.onClose },
});

function ConfirmCancel(props: ConfirmProps): React.JSX.Element {
  const { org } = useOrg();
  const cancelling = useCancelling(props);
  return (
    <Sheet opened onClose={props.onClose} {...confirmOf(props, cancelling, org.timezone)}>
      <CancelOptions {...props} />
      <ErrorLine code={cancelling.errorCode} />
    </Sheet>
  );
}

function CancelOptions({ item, canSwap, isWithCalendar, onMode }: SheetProps): React.JSX.Element {
  const addToCalendar = (): void => {
    onMode('calendar');
  };
  return (
    <>
      {canSwap && <SwapOptions shiftId={item.id} onMode={onMode} />}
      {isWithCalendar === true && (
        <OptionButton icon={Calendar} label={t('calendar.add')} onClick={addToCalendar} />
      )}
    </>
  );
}

/** The two ways to hand the shift on: propose a swap, or post it to the open-shifts board. */
function SwapOptions({ shiftId, onMode }: { shiftId: string; onMode: OnMode }): React.JSX.Element {
  const giveAway = (): void => {
    onMode('giveAway');
  };
  return (
    <>
      <ProposeSwapOption shiftId={shiftId} />
      <OptionButton icon={Share2} label={t('shift.giveAway')} onClick={giveAway} />
    </>
  );
}
