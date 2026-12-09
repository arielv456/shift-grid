// The first-period guide: the steps an admin needs before members can pick, one at a time and in
// order — recurring shifts, dates, how members get shifts, the self-cancel rule, then a check. The steps
// only fill a draft kept in the tab; the last step saves it all and publishes it or keeps it as a
// draft. The step is in the address and the draft in session storage, so a reload resumes.
import {
  parseCategory,
  parsePost,
  parseShiftType,
  type Category,
  type Period,
  type Post,
  type ShiftType,
} from '@shift-grid/rules';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Card } from '../../components/Card.tsx';
import { readyParts, useCollection, type Item } from '../../data/useFirestore.ts';
import { usePeriods } from '../../data/usePeriods.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import { GuideCancel } from './GuideCancel.tsx';
import { GuideDates } from './GuideDates.tsx';
import { GuideDone, isOutcome, type Outcome } from './GuideDone.tsx';
import { GuideReview } from './GuideReview.tsx';
import { GuideShifts } from './GuideShifts.tsx';
import { GuideStage } from './GuideStage.tsx';
import {
  clearDraft,
  cutoffHours,
  EMPTY_DRAFT,
  loadDraft,
  storeDraft,
  type GuideDraft,
} from './guideDraft.ts';
import styles from './guide.module.css';

const STEPS = ['shifts', 'dates', 'stage', 'cancel', 'review'] as const;
type Step = (typeof STEPS)[number];
const isStep = (value: string | null): value is Step => STEPS.some((step) => step === value);

export type GuideData = {
  categories: Item<Category>[];
  posts: Item<Post>[];
  shiftTypes: Item<ShiftType>[];
  periods: Item<Period>[];
};

export type StepProps = {
  data: GuideData;
  draft: GuideDraft;
  /** Changes the draft; a change is a function of the latest draft, so steps in a row never lose one. */
  onChange: (change: (draft: GuideDraft) => GuideDraft) => void;
  onNext: () => void;
  onBack: (() => void) | null;
};

/** The first step the draft is not ready to skip: an address further on falls back to it. */
function reachable(wanted: Step, draft: GuideDraft, savedCutoff: number | null): Step {
  const needs: [Step, boolean][] = [
    ['shifts', draft.shifts !== null],
    ['dates', draft.dates !== null],
    ['cancel', cutoffHours(draft, savedCutoff) !== null],
  ];
  const missing = needs.find(
    ([step, isReady]) => !isReady && STEPS.indexOf(wanted) > STEPS.indexOf(step),
  );
  return missing?.[0] ?? wanted;
}

function Progress({ step }: { step: Step }): React.JSX.Element {
  const index = STEPS.indexOf(step);
  return (
    <div className={styles.progress}>
      <p className={styles.progressText}>
        {t('guide.progress', { step: index + 1, total: STEPS.length })}
      </p>
      <div className={styles.bar} aria-hidden="true">
        {STEPS.map((item, at) => (
          <span key={item} className={styles.segment} data-done={at <= index} />
        ))}
      </div>
    </div>
  );
}

function useGuideData(orgId: string): GuideData | 'loading' | 'error' {
  return readyParts({
    categories: useCollection(`orgs/${orgId}/categories`, parseCategory),
    posts: useCollection(`orgs/${orgId}/posts`, parsePost),
    shiftTypes: useCollection(`orgs/${orgId}/shiftTypes`, parseShiftType),
    periods: usePeriods(orgId),
  });
}

function useDraft(orgId: string) {
  // Session storage is the draft's truth, so the save at the end sees each part it marks as saved at once;
  // the state only shows it.
  const [draft, setDraft] = useState<GuideDraft>(() => loadDraft(orgId));
  const onChange = (change: (current: GuideDraft) => GuideDraft): void => {
    const next = change(loadDraft(orgId));
    storeDraft(orgId, next);
    setDraft(next);
  };
  const reset = (): void => {
    clearDraft(orgId);
    setDraft(EMPTY_DRAFT);
  };
  return { draft, onChange, reset };
}

type Go = (next: Record<string, string>) => void;

/** Moves the guide through its address, back at the top of the page. */
function useGo(): Go {
  const [, setParams] = useSearchParams();
  return (next) => {
    setParams(next);
    window.scrollTo({ top: 0 });
  };
}

function useStep(draft: GuideDraft): Step {
  const { org } = useOrg();
  const [params] = useSearchParams();
  const requested = params.get('step');
  const wanted = isStep(requested) ? requested : 'shifts';
  return reachable(wanted, draft, org.settings.selfCancelCutoffHours);
}

/** On to the next step, or back to the one before (none from the first). */
function movesOf(step: Step, go: Go) {
  const at = STEPS.indexOf(step);
  const before = STEPS[at - 1];
  const onNext = (): void => {
    go({ step: STEPS[at + 1] ?? 'review' });
  };
  const onBack =
    before === undefined
      ? null
      : (): void => {
          go({ step: before });
        };
  return { onNext, onBack };
}

function useGuide(orgId: string) {
  const { draft, onChange, reset } = useDraft(orgId);
  const go = useGo();
  const step = useStep(draft);
  const onDone = (periodId: string, result: Outcome): void => {
    reset();
    go({ step: 'done', period: periodId, outcome: result });
  };
  const current = (): GuideDraft => loadDraft(orgId);
  return { step, props: { draft, onChange, ...movesOf(step, go) }, onDone, current };
}

type GuideState = ReturnType<typeof useGuide>;

function StepBody({ data, guide }: { data: GuideData; guide: GuideState }) {
  const props = { data, ...guide.props };
  switch (guide.step) {
    case 'shifts':
      return <GuideShifts {...props} />;
    case 'dates':
      return <GuideDates {...props} />;
    case 'stage':
      return <GuideStage {...props} />;
    case 'cancel':
      return <GuideCancel {...props} />;
    default:
      return <GuideReview {...props} current={guide.current} onDone={guide.onDone} />;
  }
}

function Guide() {
  const { orgId } = useOrg();
  const loaded = useGuideData(orgId);
  const guide = useGuide(orgId);
  const status = typeof loaded === 'string' ? loaded : 'ready';
  return (
    <OrgScreen title={t('guide.title')} isAdminScreen status={status}>
      <Card gap={14}>
        <Progress step={guide.step} />
        {typeof loaded !== 'string' && <StepBody data={loaded} guide={guide} />}
      </Card>
    </OrgScreen>
  );
}

function DoneScreen({ periodId, outcome }: { periodId: string; outcome: Outcome }) {
  return (
    <OrgScreen title={t('guide.title')} isAdminScreen status="ready">
      <Card gap={14}>
        <GuideDone periodId={periodId} outcome={outcome} />
      </Card>
    </OrgScreen>
  );
}

export function GuideScreen(): React.JSX.Element {
  const [params] = useSearchParams();
  const doneId = params.get('period');
  const outcome = params.get('outcome');
  if (params.get('step') === 'done' && doneId !== null && isOutcome(outcome)) {
    return <DoneScreen periodId={doneId} outcome={outcome} />;
  }
  return <Guide />;
}
