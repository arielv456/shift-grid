// Guide step 4: until when members may cancel a shift on their own. Required before publishing
// and deliberately without a suggested value: the field starts empty unless it is already set.
// The value stays in the guide's draft and is saved at the last step.
import { TextField } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { cutoffHours, MAX_CUTOFF_HOURS } from './guideDraft.ts';
import type { StepProps } from './GuideScreen.tsx';
import { StepFooter, StepHead } from './GuideParts.tsx';

const cutoffError = (text: string, isValid: boolean): string | undefined =>
  text.trim() !== '' && !isValid ? t('guide.cancel.invalid', { max: MAX_CUTOFF_HOURS }) : undefined;

export function GuideCancel({ draft, onChange, onNext, onBack }: StepProps): React.JSX.Element {
  const saved = useOrg().org.settings.selfCancelCutoffHours;
  const text = draft.cutoffText ?? (saved === null ? '' : String(saved));
  const isValid = cutoffHours(draft, saved) !== null;
  const setText = (value: string): void => {
    onChange((current) => ({ ...current, cutoffText: value }));
  };
  return (
    <>
      <StepHead title={t('guide.cancel.title')} text={t('guide.cancel.text')} />
      <CutoffField text={text} error={cutoffError(text, isValid)} onChange={setText} />
      <StepFooter isDisabled={!isValid} onBack={onBack} onNext={onNext} />
    </>
  );
}

type CutoffProps = { text: string; error: string | undefined; onChange: (value: string) => void };

function CutoffField({ text, error, onChange }: CutoffProps) {
  return (
    <TextField
      label={t('settings.swaps.selfCancel')}
      hint={t('settings.swaps.selfCancelHint')}
      error={error}
      type="number"
      inputMode="numeric"
      min={0}
      max={MAX_CUTOFF_HOURS}
      value={text}
      onChange={onChange}
    />
  );
}
