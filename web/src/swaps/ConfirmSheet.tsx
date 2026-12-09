// The sheet that asks once more before a giveaway is posted or taken: the shift on one line,
// what follows, and the call's failure under it.
import { Sheet } from '../components/Sheet.tsx';
import { InlineError } from '../components/States.tsx';
import { t } from '../i18n/index.ts';

/** The call behind the confirm button. */
export type Step = { isBusy: boolean; error: string | null; run: () => void };

const TEXTS = {
  giveAway: {
    title: 'swaps.giveAwayTitle',
    text: 'swaps.giveAwayText',
    confirm: 'swaps.giveAwayConfirm',
  },
  take: { title: 'swaps.takeTitle', text: 'swaps.takeText', confirm: 'swaps.takeConfirm' },
} as const;

type ConfirmProps = {
  name: keyof typeof TEXTS;
  line: string;
  step: Step;
  isOnline: boolean;
  onClose: () => void;
  children?: React.ReactNode;
};

const textsOf = (name: ConfirmProps['name']) => ({
  title: t(TEXTS[name].title),
  text: t(TEXTS[name].text),
});

const primaryOf = ({ name, step, isOnline }: ConfirmProps) => ({
  label: step.isBusy ? t('state.saving') : t(TEXTS[name].confirm),
  onClick: step.run,
  busy: step.isBusy,
  disabled: !isOnline,
});

export function ConfirmSheet(props: ConfirmProps): React.JSX.Element {
  return (
    <Sheet
      opened
      onClose={props.onClose}
      {...textsOf(props.name)}
      line={props.line}
      primary={primaryOf(props)}
      secondary={{ label: t('swaps.back'), onClick: props.onClose }}
    >
      {props.children}
      {props.step.error && <InlineError>{props.step.error}</InlineError>}
    </Sheet>
  );
}
