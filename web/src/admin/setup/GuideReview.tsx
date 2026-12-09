// Guide step 5: what the guide will save, worked out here from its draft since nothing is
// saved yet, and the two ways to finish — create and publish, or save as a draft. The server checks the
// period when it publishes; a refusal leaves a draft, and the done screen says what to fix.
import { formatDateRange, type Limit } from '@shift-grid/rules';
import { useState } from 'react';
import { useAction } from '../../api/useAction.ts';
import { InlineError } from '../../components/States.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { periodNameOf } from '../periods/PeriodDates.tsx';
import { METHOD_KEYS } from '../periods/StageSheet.tsx';
import { guideShiftCount } from './GuideDates.tsx';
import type { Outcome } from './GuideDone.tsx';
import { cutoffHours, type GuideDraft } from './guideDraft.ts';
import { saveGuide } from './guideSave.ts';
import type { StepProps } from './GuideScreen.tsx';
import { StepFooter, StepHead } from './GuideParts.tsx';
import styles from './guide.module.css';

type Props = StepProps & {
  /** The latest draft, as the save marks each part done. */
  current: () => GuideDraft;
  onDone: (periodId: string, outcome: Outcome) => void;
};

/** createPeriod's refusals, explained with the dates step's words; "back" leads there. */
const DATE_CODES = ['OVERLAP', 'INVALID_DATES'] as const;
const isDateCode = (code: string | null): code is (typeof DATE_CODES)[number] =>
  DATE_CODES.some((item) => item === code);

type DateCode = (typeof DATE_CODES)[number];
type Dates = NonNullable<GuideDraft['dates']>;
type Pressed = 'publish' | 'draft';
type Row = { label: string; value: string };

export function GuideReview(props: Props): React.JSX.Element {
  const { dates } = props.draft;
  if (dates === null) return <StepHead title={t('guide.review.title')} text={t('state.loading')} />;
  return <Review {...props} dates={dates} />;
}

function Review(props: Props & { dates: Dates }) {
  const saving = useGuideSave(props);
  const rows = useReviewRows(props, props.dates);
  const code = saving.action.errorCode;
  const dateError = isDateCode(code) ? code : null;
  return (
    <>
      <StepHead title={t('guide.review.title')} text={t('guide.review.text')} />
      <Summary rows={rows} />
      {dateError && <InlineError>{t(`periods.create.${dateError}`)}</InlineError>}
      <ReviewFooter saving={saving} dateError={dateError} onBack={props.onBack} />
    </>
  );
}

/** Saves everything; `pressed` says which button's save is on its way. */
function useGuideSave({ data, onChange, current, onDone }: Props) {
  const { orgId, org } = useOrg();
  const action = useAction();
  const [pressed, setPressed] = useState<Pressed>('publish');
  const save = (isPublishing: boolean) => (): void => {
    setPressed(isPublishing ? 'publish' : 'draft');
    action.run(
      () => saveGuide({ orgId, org, data, current, onChange }, isPublishing),
      (answer) => {
        onDone(answer.periodId, answer.outcome);
      },
    );
  };
  return { action, pressed, save };
}

type Saving = ReturnType<typeof useGuideSave>;

function periodText(dates: Dates): string {
  const name = periodNameOf(dates);
  const range = formatDateRange(dates.startDate, dates.endDate);
  // A suggested name already holds the dates; they are added only to a name that lacks them.
  return name.includes(range) ? name : `${name}, ${range}`;
}

const cutoffText = (cutoff: number | null): string =>
  cutoff === null ? '' : t('guide.review.cancelHours', { hours: cutoff });

const rulesText = ({ min, max }: Limit): string =>
  min !== null && min === max
    ? t('guide.review.rulesExact', { count: min })
    : t('guide.review.rulesDefault');

function useReviewRows({ data, draft }: Props, dates: Dates): Row[] {
  const { org } = useOrg();
  const count = guideShiftCount(data, draft, dates.startDate, dates.endDate);
  const cutoff = cutoffHours(draft, org.settings.selfCancelCutoffHours);
  return [
    { label: t('guide.review.period'), value: periodText(dates) },
    { label: t('guide.review.shifts'), value: t('periods.header.shifts', { count }) },
    { label: t('guide.review.stage'), value: t(METHOD_KEYS[draft.stage]) },
    { label: t('guide.review.cancel'), value: cutoffText(cutoff) },
    { label: t('guide.review.rules'), value: rulesText(org.defaultRules.total) },
  ];
}

function Summary({ rows }: { rows: Row[] }) {
  return (
    <dl className={styles.summary}>
      {rows.map((row) => (
        <div key={row.label} className={styles.summaryRow}>
          <dt>{row.label}</dt>
          <dd data-missing={row.value === '' || undefined}>
            {row.value === '' ? t('setup.missing') : row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const draftButton = ({ action, pressed, save }: Saving) => ({
  label: t('guide.review.saveDraft'),
  isBusy: action.isBusy && pressed === 'draft',
  onClick: save(false),
});

type FooterProps = { saving: Saving; dateError: DateCode | null; onBack: Props['onBack'] };

function ReviewFooter({ saving, dateError, onBack }: FooterProps) {
  const { action, pressed, save } = saving;
  return (
    <StepFooter
      nextLabel={t('guide.review.publish')}
      isBusy={action.isBusy && pressed === 'publish'}
      secondary={draftButton(saving)}
      errorCode={dateError ? null : action.errorCode}
      onBack={onBack}
      onNext={save(true)}
    />
  );
}
