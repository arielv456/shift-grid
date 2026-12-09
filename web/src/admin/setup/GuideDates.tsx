// Guide step 2: the period's dates, kept in the guide's draft until the last step. The
// count of shifts it will get includes the recurring shifts not saved yet, and dates that touch another
// period are caught here, before anything is sent.
import { formatDateRange } from '@shift-grid/rules';
import { InlineError } from '../../components/States.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import shared from '../../org/org.module.css';
import { periodNameOf, PeriodDatesFields, usePeriodDates } from '../periods/PeriodDates.tsx';
import { draftShiftCount, shiftCountFor } from '../recurring/recurringShift.ts';
import type { GuideDraft } from './guideDraft.ts';
import type { GuideData, StepProps } from './GuideScreen.tsx';
import { StepFooter, StepHead } from './GuideParts.tsx';

/** The number of shifts the period gets: the saved recurring shifts and the guide's new ones. */
export function guideShiftCount(
  data: GuideData,
  draft: GuideDraft,
  start: string,
  end: string,
): number {
  const pending = (draft.shifts ?? []).map((item) => item.draft);
  return shiftCountFor(data.shiftTypes, start, end) + draftShiftCount(pending, start, end);
}

/** The dates as typed, and what is wrong with them: out of order, or touching another period. */
function useNewDates({ data, draft }: StepProps) {
  const { org } = useOrg();
  const ends = data.periods.map((item) => item.data.endDate);
  const dates = usePeriodDates(ends, org.timezone, draft.dates);
  const { startDate, endDate } = dates;
  const isOrdered = startDate !== '' && endDate !== '' && startDate <= endDate;
  const hasOverlap =
    isOrdered &&
    data.periods.some((item) => startDate <= item.data.endDate && endDate >= item.data.startDate);
  return { dates, isOrdered, hasOverlap };
}

/** Each way out of the step keeps the typed dates in the draft. */
function keepingDates(props: StepProps, value: GuideDraft['dates']) {
  const keep = (): void => {
    props.onChange((current) => ({ ...current, dates: value }));
  };
  const keepThen = (step: () => void) => (): void => {
    keep();
    step();
  };
  return { onBack: props.onBack && keepThen(props.onBack), onNext: keepThen(props.onNext) };
}

function NewDates(props: StepProps): React.JSX.Element {
  const { dates, isOrdered, hasOverlap } = useNewDates(props);
  const count = guideShiftCount(props.data, props.draft, dates.startDate, dates.endDate);
  const isDisabled = dates.name.trim() === '' || !isOrdered || hasOverlap;
  return (
    <>
      <PeriodDatesFields dates={dates} />
      <p className={shared.muted}>{t('periods.create.preview', { count })}</p>
      {hasOverlap && <InlineError>{t('periods.create.OVERLAP')}</InlineError>}
      {!isOrdered && <InlineError>{t('periods.create.INVALID_DATES')}</InlineError>}
      <StepFooter isDisabled={isDisabled} {...keepingDates(props, dates.value)} />
    </>
  );
}

/** After a save that stopped half-way the period exists: its dates are changed in the editor. */
function MadeDates({ draft, onNext, onBack }: StepProps): React.JSX.Element {
  return (
    <>
      {draft.dates && (
        <p>
          <strong>{periodNameOf(draft.dates)}</strong>
          {' · '}
          {formatDateRange(draft.dates.startDate, draft.dates.endDate)}
        </p>
      )}
      <p className={shared.muted}>{t('guide.dates.made')}</p>
      <StepFooter onNext={onNext} onBack={onBack} />
    </>
  );
}

export function GuideDates(props: StepProps): React.JSX.Element {
  return (
    <>
      <StepHead title={t('guide.dates.title')} text={t('guide.dates.text')} />
      {props.draft.periodId === null ? <NewDates {...props} /> : <MadeDates {...props} />}
    </>
  );
}
