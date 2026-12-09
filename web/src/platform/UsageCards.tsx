// The usage screen's two lower cards: how the product
// is used, and how the system runs.
import { EMAIL_DAILY_QUOTA, type UsageDaily } from '@shift-grid/rules';
import { ExternalLink } from 'lucide-react';
import { Card, Chip } from '../components/Card.tsx';
import { FIREBASE_OPTIONS } from '../config.ts';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import styles from './usage.module.css';
import { NONE, numberOr, Progress } from './UsageParts.tsx';
import { percent } from './usageView.ts';

const MINUTES_PER_HOUR = 60;

function firstPick(minutes: number | null): string {
  if (minutes === null) return NONE;
  return t('usage.hours', { count: Math.round(minutes / MINUTES_PER_HOUR) });
}

type FigureKey = 'invites' | 'firstPick' | 'quota' | 'swaps' | 'cancels' | 'auto';

function figuresOf(e: UsageDaily['engagement']): [FigureKey, string][] {
  return [
    ['invites', `${String(e.invitesUsed)}/${String(e.invitesSent)}`],
    ['firstPick', firstPick(e.firstPickMedianMinutes)],
    ['quota', e.quotaMembers === 0 ? NONE : `${String(percent(e.quotaMet, e.quotaMembers))}%`],
    ['swaps', `${String(e.swapsDone)}/${String(e.swapsRequested)}`],
    ['cancels', String(e.selfCancels)],
    ['auto', t('usage.ofTotal', { count: e.periodsWithAuto, total: e.periodsPublished })],
  ];
}

export function ProductUse({ snapshot }: { snapshot: UsageDaily }): React.JSX.Element {
  return (
    <Card gap={8}>
      <h2 className={styles.cardTitle}>{t('usage.product')}</h2>
      <span className={styles.label}>{t('usage.productSub')}</span>
      <dl className={styles.figures}>
        {figuresOf(snapshot.engagement).map(([key, value]) => (
          <Figure key={key} label={t(`usage.figure.${key}`)} value={value} />
        ))}
      </dl>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.figure}>{value}</dd>
    </div>
  );
}

type OperationsProps = { snapshot: UsageDaily | null; emailsToday: number };

export function Operations({ snapshot, emailsToday }: OperationsProps): React.JSX.Element {
  return (
    <Card gap={8}>
      <h2 className={styles.cardTitle}>{t('usage.ops')}</h2>
      <EmailsToday sent={emailsToday} />
      <div className={styles.row}>
        <span>{t('usage.failed')}</span>
        <strong>{numberOr(snapshot?.operations.failedNotifications7)}</strong>
      </div>
      <Mismatches count={snapshot?.operations.integrityMismatches} />
      <ConsoleLink />
    </Card>
  );
}

function EmailsToday({ sent }: { sent: number }): React.JSX.Element {
  return (
    <>
      <span className={styles.label}>{t('usage.emailsToday')}</span>
      <strong className={styles.figure}>{`${String(sent)}/${String(EMAIL_DAILY_QUOTA)}`}</strong>
      <Progress part={sent} whole={EMAIL_DAILY_QUOTA} />
    </>
  );
}

function Mismatches({ count }: { count: number | null | undefined }): React.JSX.Element {
  return (
    <div className={styles.row}>
      <span>{t('usage.mismatches')}</span>
      {count === undefined || count === null ? (
        <span className={styles.label}>{t('usage.notRun')}</span>
      ) : (
        <Chip tone={count === 0 ? 'ok' : 'warn'}>{String(count)}</Chip>
      )}
    </div>
  );
}

function ConsoleLink(): React.JSX.Element {
  const consoleUrl = `https://console.firebase.google.com/project/${FIREBASE_OPTIONS.projectId}/overview`;
  return (
    <div className={styles.row}>
      <a className={styles.link} href={consoleUrl} target="_blank" rel="noreferrer">
        <span>{t('usage.console')}</span>
        <ExternalLink size={SIZE.iconSmall} aria-hidden="true" />
      </a>
    </div>
  );
}
