// The shared system states (design: S01-States): loading, error with retry, empty, and the
// banners for a new version and for settings that still need an answer.
import { CircleAlert, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import { Button } from './Button.tsx';
import styles from './States.module.css';

/** Placeholder blocks while the first data arrives. */
export function Skeleton({ label }: { label: string }): React.JSX.Element {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={styles.skeleton}>
      <div className={styles.skeletonCard} />
      <div className={styles.skeletonRow} />
      <div className={styles.skeletonRow} />
    </div>
  );
}

type ErrorStateProps = { title: string; text: string; retryLabel: string; onRetry: () => void };

/** The generic "could not load" state, with a retry. */
export function LoadError({ onRetry }: { onRetry: () => void }): React.JSX.Element {
  return (
    <ErrorState
      title={t('state.errorTitle')}
      text={t('state.errorText')}
      retryLabel={t('state.retry')}
      onRetry={onRetry}
    />
  );
}

/** Nothing fails silently: what happened, that nothing was lost, and a way to try again. */
export function ErrorState(props: ErrorStateProps): React.JSX.Element {
  const { title, text, retryLabel, onRetry } = props;
  return (
    <section role="alert" className={styles.error}>
      <span className={styles.errorIcon}>
        <CircleAlert size={SIZE.iconState} aria-hidden="true" />
      </span>
      <strong className={styles.stateTitle}>{title}</strong>
      <p className={styles.stateText}>{text}</p>
      <Button fullWidth onClick={onRetry}>
        {retryLabel}
      </Button>
    </section>
  );
}

type EmptyStateProps = { icon: ReactNode; title: string; text: string; action?: ReactNode };

/** An empty list explains why it is empty and offers the next step. */
export function EmptyState({ icon, title, text, action }: EmptyStateProps): React.JSX.Element {
  return (
    <div className={styles.empty}>
      <span className={styles.emptyIcon}>{icon}</span>
      <strong className={styles.stateTitle}>{title}</strong>
      <p className={styles.stateText}>{text}</p>
      {action}
    </div>
  );
}

type UpdateBannerProps = { text: string; actionLabel: string; onAction: () => void };

/** `STALE_CLIENT`: the page is too old for the server; refreshing is the only way on. */
export function UpdateBanner(props: UpdateBannerProps): React.JSX.Element {
  const { text, actionLabel, onAction } = props;
  return (
    <div role="alert" className={styles.update}>
      <RefreshCw size={SIZE.icon} aria-hidden="true" />
      <span className={styles.updateText}>{text}</span>
      <button type="button" className={styles.updateAction} onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  );
}

/** Offline: the screen shows the last data it has, and nothing can be picked or cancelled. */
export function OfflineBar({ text }: { text: string }): React.JSX.Element {
  return (
    <p role="status" className={styles.offline}>
      <CircleAlert size={SIZE.icon} aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
}

type NoticeProps = { title: string; text: string; action?: ReactNode };

/**
 * A warm notice for something the admins still have to decide (A05-Settings "complete the settings"),
 * with an optional action beside the text (A01-Overview).
 */
export function Notice({ title, text, action }: NoticeProps): React.JSX.Element {
  return (
    <aside className={styles.notice}>
      <span className={styles.noticeIcon}>
        <CircleAlert size={SIZE.icon} aria-hidden="true" />
      </span>
      <span className={styles.noticeBody}>
        <strong>{title}</strong>
        <span className={styles.noticeText}>{text}</span>
      </span>
      {action && <span className={styles.noticeAction}>{action}</span>}
    </aside>
  );
}

/** A problem with something the user just tried; announced when it appears. */
export function InlineError({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <p role="alert" className={styles.inlineError}>
      {children}
    </p>
  );
}
