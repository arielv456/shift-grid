// The top card of the auto-assign draft screen in each of its states (design: A02-AutoDraft): the
// summary with publish and delete, the run still working, publishing on its way (or stopped half-way), and
// the published result. A run can take up to about two minutes, so its card shows the time so far.
import type { DraftDoc, PeriodStatus } from '@shift-grid/rules';
import { CircleCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, ButtonLink } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { t } from '../../i18n/index.ts';
import { SIZE } from '../../theme/tokens.ts';
import { draftSummary, elapsedText, publishProgress } from './autoDraft.ts';
import styles from './autoDraft.module.css';

const TICK_MS = 1000;

/** A clock for the elapsed time of a run: a timer is a side effect, so it lives in an effect. */
function useElapsed(startedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now - startedAt;
}

export type DraftSheet = 'publish' | 'discard' | 'run';
export type OnSheet = (sheet: DraftSheet) => void;

type Actions = {
  draft: DraftDoc;
  /** Online, the period still open, nothing running: publish and run again are offered. */
  canAct: boolean;
  canDiscard: boolean;
  onSheet: OnSheet;
};

const opener = (onSheet: OnSheet, sheet: DraftSheet) => (): void => {
  onSheet(sheet);
};

function PublishButton({ draft, canAct, onSheet }: Actions) {
  return (
    <Button
      onClick={opener(onSheet, 'publish')}
      disabled={!canAct || draft.assignments.length === 0}
    >
      {t('autoDraft.publish')}
    </Button>
  );
}

function SummaryActions(props: Actions) {
  const { canAct, canDiscard, onSheet } = props;
  return (
    <div className={styles.actions}>
      <PublishButton {...props} />
      <Button variant="secondary" onClick={opener(onSheet, 'discard')} disabled={!canDiscard}>
        {t('autoDraft.discard')}
      </Button>
      <Button variant="secondary" onClick={opener(onSheet, 'run')} disabled={!canAct}>
        {t('autoDraft.rerun')}
      </Button>
    </div>
  );
}

function SummaryText({ draft }: { draft: DraftDoc }) {
  const { assigned, total } = draftSummary(draft);
  return (
    <div className={styles.summaryText}>
      <span className={styles.kicker}>{t(`autoDraft.kind.${draft.scope}`)}</span>
      <strong className={styles.summaryTitle}>{t('autoDraft.summary', { assigned, total })}</strong>
    </div>
  );
}

type SummaryProps = Actions & { periodStatus: PeriodStatus };

export function SummaryCard({ periodStatus, ...actions }: SummaryProps): React.JSX.Element {
  return (
    <Card gap={12}>
      <div className={styles.summaryTop}>
        <SummaryText draft={actions.draft} />
        <SummaryActions {...actions} />
      </div>
      <p className={styles.hint}>
        {t(periodStatus === 'draft' ? 'autoDraft.unchangedDraft' : 'autoDraft.unchanged')}
      </p>
    </Card>
  );
}

/** A card's title, announced as it changes. */
function StatusTitle({ text }: { text: string }) {
  return (
    <div role="status">
      <h2 className={styles.cardTitle}>{text}</h2>
    </div>
  );
}

export function RunningCard({ startedAt }: { startedAt: number }): React.JSX.Element {
  const elapsed = useElapsed(startedAt);
  return (
    <Card gap={12}>
      <StatusTitle text={t('autoDraft.running.title')} />
      <p className={styles.hint}>{t('autoDraft.running.text')}</p>
      <div className={styles.progress} role="progressbar" aria-label={t('autoDraft.running.label')}>
        <div className={styles.progressMoving} />
      </div>
      <span className={styles.figure}>
        {t('autoDraft.running.elapsed', { time: elapsedText(elapsed) })}
      </span>
    </Card>
  );
}

function PublishBar({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <div
      className={styles.progress}
      role="progressbar"
      aria-label={t('autoDraft.publishing.label')}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
    >
      <div className={styles.progressBar} style={{ inlineSize: `${String(percent)}%` }} />
    </div>
  );
}

type PublishingProps = {
  draft: DraftDoc;
  /** No answer is awaited here: the publish stopped half-way (or runs elsewhere) and can be resumed. */
  isStopped: boolean;
  canResume: boolean;
  onResume: () => void;
};

function ResumeAction({ canResume, onResume }: PublishingProps) {
  return (
    <div className={styles.actions}>
      <Button onClick={onResume} disabled={!canResume}>
        {t('autoDraft.publishing.resume')}
      </Button>
    </div>
  );
}

export function PublishingCard(props: PublishingProps): React.JSX.Element {
  const { done, total } = publishProgress(props.draft);
  return (
    <Card gap={12}>
      <StatusTitle text={t('autoDraft.publishing.title')} />
      <p className={styles.hint}>
        {t(props.isStopped ? 'autoDraft.publishing.interrupted' : 'autoDraft.publishing.text')}
      </p>
      <PublishBar done={done} total={total} />
      <span className={styles.figure}>{t('autoDraft.publishing.progress', { done, total })}</span>
      {props.isStopped && <ResumeAction {...props} />}
    </Card>
  );
}

type PublishedProps = {
  counts: { published: number; skipped: number };
  periodStatus: PeriodStatus;
  overview: string;
  canRun: boolean;
  onRun: () => void;
};

function PublishedTitle() {
  return (
    <div role="status">
      <h2 className={styles.okTitle}>
        <CircleCheck size={SIZE.icon} aria-hidden="true" />
        <span>{t('autoDraft.published.title')}</span>
      </h2>
    </div>
  );
}

function PublishedActions({ overview, canRun, onRun }: PublishedProps) {
  return (
    <div className={styles.actions}>
      <ButtonLink to={overview} variant="secondary">
        {t('autoDraft.published.toOverview')}
      </ButtonLink>
      <Button variant="secondary" onClick={onRun} disabled={!canRun}>
        {t('autoDraft.published.runAgain')}
      </Button>
    </div>
  );
}

export function PublishedCard(props: PublishedProps): React.JSX.Element {
  return (
    <Card gap={12}>
      <PublishedTitle />
      <p className={styles.hint}>{t('autoDraft.published.text', props.counts)}</p>
      {props.periodStatus === 'draft' && (
        <p className={styles.hint}>{t('autoDraft.published.notifyDraft')}</p>
      )}
      <PublishedActions {...props} />
    </Card>
  );
}
