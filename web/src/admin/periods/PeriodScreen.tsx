// The period's page, for admins (design: A03-Period). Its
// content follows the status: a draft shows the header and four numbered steps — shifts, how
// members get shifts, rules, check and publish — each with what is set or missing; a scheduled,
// active or closed period shows its live status first and the steps under "period settings"; an archived
// one its report. With `?tab=` it is one step on a screen of its own, with a link back. Assignments that
// stopped fitting after a change made elsewhere are listed for a decision.
import type { FeasibilityDoc, Period, ViolationsDoc } from '@shift-grid/rules';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { call } from '../../api/call.ts';
import { BackLink } from '../../components/BackLink.tsx';
import { Button } from '../../components/Button.tsx';
import { Card, Toast } from '../../components/Card.tsx';
import { InlineError, Notice, Skeleton } from '../../components/States.tsx';
import { useOpen, type Opening } from '../../components/useOpen.ts';
import { useNow } from '../../data/useNow.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { OrgScreen } from '../../org/OrgScreen.tsx';
import shared from '../../org/org.module.css';
import { useSharedAdminPeriod } from '../overview/AdminPeriodLayout.tsx';
import { ShareActions } from '../overview/ShareActions.tsx';
import { PeriodReport } from '../reports/PeriodReport.tsx';
import { DecisionSheet } from './DecisionSheet.tsx';
import { useDecision, type Decision, type OutcomeAnswer, type Resolution } from './decisions.ts';
import { LiveStatus } from './LiveStatus.tsx';
import { PeriodHeader } from './PeriodHeader.tsx';
import { PeriodStepContent } from './PeriodStepContent.tsx';
import { PERIOD_STEPS, PeriodSteps, STEP_KEYS, type PeriodStep } from './PeriodSteps.tsx';
import styles from './steps.module.css';
import { usePeriodData, type PeriodData } from './usePeriodData.ts';

type OnToast = (text: string) => void;
type CardProps = { count: number; decision: Decision; onDecide: () => void };
type Published = React.ComponentProps<typeof PeriodReport>['data'];
type View = 'draft' | 'live' | 'step';
type BodyProps = {
  periodId: string;
  step: PeriodStep | null;
  data: PeriodData;
  decision: Decision;
  onToast: OnToast;
};

const isStep = (value: string | null): value is PeriodStep =>
  PERIOD_STEPS.some((step) => step === value);

const isLiveOf = (step: PeriodStep | null, period: Period | null): period is Period =>
  step === null && period !== null && period.status !== 'draft';

const viewOf = (step: PeriodStep | null, period: Period): View =>
  step !== null ? 'step' : isLiveOf(step, period) ? 'live' : 'draft';

function titleOf(step: PeriodStep | null, period: Period | null): string {
  if (step !== null) return t(STEP_KEYS[step]);
  return isLiveOf(step, period) ? period.name : t('periods.editor');
}

const hasViolationsIn = (found: ViolationsDoc | null): found is ViolationsDoc =>
  found !== null && (found.violations.length > 0 || found.overHeadcount.length > 0);

const errorCountOf = (feasibility: FeasibilityDoc | null): number | null =>
  feasibility === null
    ? null
    : feasibility.issues.filter((issue) => issue.severity === 'error').length;

const resolveRequest =
  (found: ViolationsDoc, periodId: string, orgId: string) => (resolutions?: Resolution[]) =>
    call<OutcomeAnswer>(
      'resolveViolations',
      { periodId, resolutions: resolutions ?? [] },
      { orgId },
    ).then((answer): OutcomeAnswer => {
      // The first call carries no decisions: it only opens the sheet with the stored list.
      if (resolutions) return answer;
      const { violations, overHeadcount } = found;
      return { ok: true, status: 'needsDecision', violations, overHeadcount };
    });

function ViolationsCard({ count, decision, onDecide }: CardProps) {
  return (
    <div className={shared.actions}>
      <Notice
        title={t('periods.violations.title')}
        text={t('periods.violations.text', { count })}
      />
      <Button variant="compact" busy={decision.action.isBusy} onClick={onDecide}>
        {t('periods.violations.decide')}
      </Button>
    </div>
  );
}

function ViolationsNotice({ periodId, data, decision, onToast }: BodyProps) {
  const { orgId } = useOrg();
  const found = data.violations;
  if (!hasViolationsIn(found)) return null;
  const resolve = (): void => {
    decision.save(resolveRequest(found, periodId, orgId), () => {
      onToast(t('state.saved'));
    });
  };
  const count = found.violations.length + found.overHeadcount.length;
  return <ViolationsCard count={count} decision={decision} onDecide={resolve} />;
}

/**
 * The top of a published period's page: live status while it runs, its report once archived. Both
 * read the layout's one subscription, which gap filling and the printable board share.
 */
function PeriodNow({ onToast }: { onToast: OnToast }): React.JSX.Element | null {
  const { loaded } = useSharedAdminPeriod();
  if (loaded.status === 'loading') return <Skeleton label={t('state.loading')} />;
  if (loaded.status === 'error') return <InlineError>{t('state.errorText')}</InlineError>;
  if (loaded.data === null) return null;
  return <PublishedNow data={loaded.data} onToast={onToast} />;
}

function PublishedNow({ data, onToast }: { data: Published; onToast: OnToast }) {
  const now = useNow();
  // `closed` only ends picking: the shifts still run, so the live status stays until it is archived.
  if (data.period.status !== 'archived') {
    return <LiveStatus data={data} now={now} showToast={onToast} />;
  }
  return (
    <>
      <ShareActions data={data} onToast={onToast} />
      <PeriodReport data={data} />
    </>
  );
}

function LiveTop({ onToast }: BodyProps) {
  return <PeriodNow onToast={onToast} />;
}

function StepBack() {
  const { pathname } = useLocation();
  return <BackLink to={pathname} label={t('periods.steps.back')} />;
}

function DraftHeader({ periodId, data }: BodyProps) {
  return <PeriodHeader periodId={periodId} period={data.period} shiftCount={data.shifts.length} />;
}

const TOPS: Record<View, (props: BodyProps) => React.JSX.Element> = {
  draft: DraftHeader,
  live: LiveTop,
  step: StepBack,
};

function useStepsProps({ data }: BodyProps) {
  const { pathname } = useLocation();
  const errorCount = errorCountOf(data.feasibility);
  return { period: data.period, shiftCount: data.shifts.length, errorCount, base: pathname };
}

function DraftSteps(props: BodyProps) {
  return <PeriodSteps {...useStepsProps(props)} />;
}

function SettingsHead({ shown }: { shown: Opening }) {
  return (
    <div className={styles.settingsHead}>
      <h2 className={styles.cardTitle}>{t('periods.settings.title')}</h2>
      <Button
        variant="compact"
        aria-expanded={shown.isOpen}
        onClick={shown.isOpen ? shown.close : shown.open}
      >
        {t(shown.isOpen ? 'periods.settings.hide' : 'periods.settings.show')}
      </Button>
    </div>
  );
}

/** The period's steps under its live status, folded until asked for. */
function LiveSettings(props: BodyProps) {
  const shown = useOpen();
  const stepsProps = useStepsProps(props);
  return (
    <Card gap={8}>
      <SettingsHead shown={shown} />
      {shown.isOpen && <p className={styles.text}>{t('periods.settings.text')}</p>}
      {shown.isOpen && <PeriodSteps {...stepsProps} isCompact />}
    </Card>
  );
}

function StepScreen({ step, ...props }: BodyProps) {
  return step === null ? null : <PeriodStepContent step={step} {...props} />;
}

const BOTTOMS: Record<View, (props: BodyProps) => React.JSX.Element | null> = {
  draft: DraftSteps,
  live: LiveSettings,
  step: StepScreen,
};

function OpenDecision({ data, decision }: BodyProps) {
  if (!decision.pending) return null;
  return (
    <DecisionSheet
      found={decision.pending}
      shifts={data.shifts}
      rules={data.period.rules}
      isBusy={decision.action.isBusy}
      errorCode={decision.action.errorCode}
      onDecide={decision.decide}
      onClose={decision.cancel}
    />
  );
}

function PeriodBody(props: BodyProps) {
  const view = viewOf(props.step, props.data.period);
  const Top = TOPS[view];
  const Bottom = BOTTOMS[view];
  return (
    <>
      <Top {...props} />
      <ViolationsNotice {...props} />
      {props.decision.hasPartial && <InlineError>{t('periods.decision.partial')}</InlineError>}
      <Bottom {...props} />
      <OpenDecision {...props} />
    </>
  );
}

function usePeriodScreen() {
  const { orgId } = useOrg();
  const { periodId = '' } = useParams();
  const [params] = useSearchParams();
  const requested = params.get('tab');
  // The layout's toast, so "assigned" from gap filling still shows back on this page.
  const { toast, showToast } = useSharedAdminPeriod();
  const { ready, watched } = usePeriodData(orgId, periodId);
  const decision = useDecision(watched);
  const step = isStep(requested) ? requested : null;
  return { orgId, periodId, step, toast, onToast: showToast, ready, decision };
}

type Screen = ReturnType<typeof usePeriodScreen>;

const dataOf = ({ ready }: Screen): PeriodData | null =>
  typeof ready === 'string' || ready.period === null ? null : { ...ready, period: ready.period };

function frameOf({ ready, step, toast }: Screen, data: PeriodData | null) {
  if (data === null)
    return {
      title: titleOf(step, null),
      status: ready === 'error' ? ('error' as const) : ('loading' as const),
    };
  return {
    title: titleOf(step, data.period),
    ...(step === null ? {} : { context: data.period.name, hasOwnBackLink: true }),
    status: 'ready' as const,
    toast: toast && <Toast>{toast}</Toast>,
  };
}

export function PeriodScreen(): React.JSX.Element {
  const screen = usePeriodScreen();
  const data = dataOf(screen);
  if (typeof screen.ready !== 'string' && screen.ready.period === null) {
    return <Navigate to={`/o/${screen.orgId}/admin/periods`} replace />;
  }
  return (
    <OrgScreen isAdminScreen {...frameOf(screen, data)}>
      {data && <PeriodBody {...screen} data={data} />}
    </OrgScreen>
  );
}
