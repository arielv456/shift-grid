// The period editor's page: four numbered steps in the order the work is done — shifts, how
// members get shifts, rules, check and publish — one row each with what is set, or what is missing. A row
// opens its step on a screen of its own (`?tab=`), in place of the four pill tabs, which proved unclear.
import type { Period } from '@shift-grid/rules';
import { Check, ChevronLeft } from 'lucide-react';
import { Link } from 'react-router';
import { t, type MessageKey } from '../../i18n/index.ts';
import { SIZE } from '../../theme/tokens.ts';
import { METHOD_KEYS } from './StageSheet.tsx';
import { STATUS_KEYS } from './StatusChip.tsx';
import styles from './steps.module.css';

export const PERIOD_STEPS = ['shifts', 'stages', 'rules', 'feasibility'] as const;
export type PeriodStep = (typeof PERIOD_STEPS)[number];
export const STEP_KEYS: Record<PeriodStep, MessageKey> = {
  shifts: 'periods.tab.shifts',
  stages: 'periods.tab.stages',
  rules: 'periods.tab.rules',
  feasibility: 'periods.tab.feasibility',
};

/** done: set; todo: missing before publishing; open: nothing to do yet, or not judged yet. */
type State = 'done' | 'todo' | 'open';

type Props = {
  period: Period;
  shiftCount: number;
  /** Errors in the stored feasibility result; null while it is being worked out. */
  errorCount: number | null;
  /** The editor's own address; a step is this plus `?tab=`. */
  base: string;
  /** Under a published period's live status: two columns on a desktop. */
  isCompact?: boolean;
};

function rulesText(period: Period): string {
  const { total } = period.rules;
  return total.min !== null && total.min === total.max
    ? t('guide.review.rulesExact', { count: total.min })
    : t('guide.review.rulesDefault');
}

function checkRow(period: Period, errorCount: number | null): { state: State; text: string } {
  if (period.status !== 'draft') return { state: 'done', text: t(STATUS_KEYS[period.status]) };
  if (period.feasibilityOk) return { state: 'open', text: t('periods.steps.ready') };
  if (errorCount === null || errorCount === 0)
    return { state: 'open', text: t('periods.feasibility.checking') };
  return { state: 'todo', text: t('periods.steps.toFix', { count: errorCount }) };
}

type Row = { state: State; text: string };

const shiftsRow = (shiftCount: number): Row =>
  shiftCount > 0
    ? { state: 'done', text: t('periods.header.shifts', { count: shiftCount }) }
    : { state: 'todo', text: t('periods.steps.shiftsTodo') };

function stagesRow(period: Period): Row {
  const methods = [...new Set(period.stages.map((stage) => stage.method))];
  if (methods.length === 0) return { state: 'todo', text: t('periods.steps.stagesTodo') };
  return { state: 'done', text: methods.map((method) => t(METHOD_KEYS[method])).join(' · ') };
}

const rowsOf = ({ period, shiftCount, errorCount }: Props): Record<PeriodStep, Row> => ({
  shifts: shiftsRow(shiftCount),
  stages: stagesRow(period),
  rules: { state: 'done', text: rulesText(period) },
  feasibility: checkRow(period, errorCount),
});

type StepProps = { step: PeriodStep; index: number; row: Row };

function StepWords({ step, index, row }: StepProps) {
  return (
    <span className={styles.words}>
      <span className={styles.name}>
        {t('periods.steps.numbered', { number: index + 1, name: t(STEP_KEYS[step]) })}
      </span>{' '}
      <span className={styles.text} data-state={row.state}>
        {row.text}
      </span>
    </span>
  );
}

function StepRow({ base, ...step }: StepProps & { base: string }) {
  return (
    <li>
      <Link to={`${base}?tab=${step.step}`} className={styles.row}>
        <span className={styles.badge} data-state={step.row.state} aria-hidden="true">
          {step.row.state === 'done' ? <Check size={SIZE.iconSmall} /> : step.index + 1}
        </span>
        <StepWords {...step} />
        <ChevronLeft className={styles.chevron} size={SIZE.icon} aria-hidden="true" />
      </Link>
    </li>
  );
}

export function PeriodSteps(props: Props): React.JSX.Element {
  const rows = rowsOf(props);
  const listClass = props.isCompact
    ? `${styles.steps ?? ''} ${styles.compact ?? ''}`
    : styles.steps;
  return (
    <ol className={listClass}>
      {PERIOD_STEPS.map((step, index) => (
        <StepRow key={step} step={step} index={index} row={rows[step]} base={props.base} />
      ))}
    </ol>
  );
}
