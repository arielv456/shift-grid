// Guide step 3: how members get their shifts, as two plain choices — the members choose for
// themselves (first come first served, the simplest start) or the admins assign. The choice stays in the
// guide's draft; its times are worked out again when the last step saves it, so a stage never starts in
// the past. The other methods are in the period editor's step 2, after the period is made.
import { useState } from 'react';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { periodNameOf } from '../periods/PeriodDates.tsx';
import { METHOD_KEYS } from '../periods/StageSheet.tsx';
import type { GuideDraft } from './guideDraft.ts';
import type { StepProps } from './GuideScreen.tsx';
import { StepFooter, StepHead } from './GuideParts.tsx';
import { StageChoice } from './StageChoice.tsx';
import { manualStagePreset, openStagePreset } from './stagePreset.ts';

export function GuideStage({ draft, onChange, onNext, onBack }: StepProps): React.JSX.Element {
  const { dates } = draft;
  return (
    <>
      <StepHead title={t('guide.stage.title')} text={t('guide.stage.text')} />
      {draft.hasSavedStage || dates === null ? (
        <p>{t('guide.stage.already', { method: t(METHOD_KEYS[draft.stage]) })}</p>
      ) : (
        <StagePicker dates={dates} value={draft.stage} onChange={onChange} />
      )}
      <p className={shared.muted}>{t('guide.stage.other')}</p>
      <StepFooter onBack={onBack} onNext={onNext} />
    </>
  );
}

type PickerProps = {
  dates: NonNullable<GuideDraft['dates']>;
  value: GuideDraft['stage'];
  onChange: StepProps['onChange'];
};

const choiceOf = (dates: PickerProps['dates'], now: number, timeZone: string) => ({
  periodName: periodNameOf(dates),
  open: openStagePreset(dates, now, timeZone),
  manual: manualStagePreset(dates, now, timeZone),
  timeZone,
});

/** The two choices with this period's real times, worked out once when the step opens. */
function StagePicker({ dates, value, onChange }: PickerProps) {
  const { org } = useOrg();
  const [now] = useState(() => Date.now());
  const choose = (stage: GuideDraft['stage']): void => {
    onChange((current) => ({ ...current, stage }));
  };
  return <StageChoice {...choiceOf(dates, now, org.timezone)} value={value} onChange={choose} />;
}
