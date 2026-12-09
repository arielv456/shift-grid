// One step of the period editor on a screen of its own (`?tab=`); every change in it is saved
// at once and confirmed with a toast.
import type { RuleSet } from '@shift-grid/rules';
import { call } from '../../api/call.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import type { Decision, OutcomeAnswer } from './decisions.ts';
import { FeasibilityTab } from './FeasibilityTab.tsx';
import type { PeriodStep } from './PeriodSteps.tsx';
import { PublishCard } from './PublishCard.tsx';
import { RecurrenceCard } from './RecurrenceCard.tsx';
import { liveCategoriesOf, RulesEditor } from './RulesEditor.tsx';
import { ShiftsTab } from './ShiftsTab.tsx';
import { StagesTab } from './StagesTab.tsx';
import type { PeriodData } from './usePeriodData.ts';

type StepProps = {
  step: PeriodStep;
  periodId: string;
  data: PeriodData;
  decision: Decision;
  onToast: (text: string) => void;
};

const savedToast = (onToast: (text: string) => void) => (): void => {
  onToast(t('state.saved'));
};

function ShiftsStep({ periodId, data, decision, onToast }: StepProps) {
  return <ShiftsTab {...data} periodId={periodId} decision={decision} onSaved={onToast} />;
}

function StagesStep({ periodId, data, onToast }: StepProps) {
  return <StagesTab periodId={periodId} period={data.period} onSaved={savedToast(onToast)} />;
}

function useSaveRules({ periodId, decision, onToast }: StepProps) {
  const { orgId } = useOrg();
  return (rules: RuleSet): void => {
    decision.save(
      (resolutions) =>
        call<OutcomeAnswer>(
          'updatePeriod',
          { periodId, rules, ...(resolutions ? { resolutions } : {}) },
          { orgId },
        ),
      savedToast(onToast),
    );
  };
}

function RulesStep(props: StepProps) {
  const { periodId, data, decision } = props;
  const isDraft = data.period.status === 'draft';
  return (
    <RulesEditor
      key={periodId}
      rules={data.period.rules}
      categories={liveCategoriesOf(data.categories)}
      isBusy={decision.action.isBusy}
      errorCode={decision.pending ? null : decision.action.errorCode}
      note={t(isDraft ? 'periods.rules.noteDraft' : 'periods.rules.notePublished')}
      onSave={useSaveRules(props)}
    />
  );
}

function PublishIfDraft({ periodId, data, onToast }: StepProps) {
  const published = (): void => {
    onToast(t('periods.header.published'));
  };
  if (data.period.status !== 'draft') return null;
  return <PublishCard periodId={periodId} period={data.period} onPublished={published} />;
}

function FeasibilityStep(props: StepProps) {
  const { periodId, data, onToast } = props;
  return (
    <>
      <FeasibilityTab
        feasibility={data.feasibility}
        rules={data.period.rules}
        members={data.members}
        posts={data.posts}
      />
      <PublishIfDraft {...props} />
      <RecurrenceCard periodId={periodId} period={data.period} onSaved={savedToast(onToast)} />
    </>
  );
}

const STEPS: Record<PeriodStep, (props: StepProps) => React.JSX.Element> = {
  shifts: ShiftsStep,
  stages: StagesStep,
  rules: RulesStep,
  feasibility: FeasibilityStep,
};

export function PeriodStepContent(props: StepProps): React.JSX.Element {
  const Step = STEPS[props.step];
  return <Step {...props} />;
}
