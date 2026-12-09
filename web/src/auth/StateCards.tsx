// The auth cards every entry page shares (design: M01-Auth): loading the app, a read that failed, and
// waiting for the admins' approval.
import { CircleAlert, Clock } from 'lucide-react';
import { AuthCard, stateIcon } from '../components/AuthCard.tsx';
import { Button } from '../components/Button.tsx';
import { t } from '../i18n/index.ts';
import { signOutOfApp } from './useGoogleSignIn.ts';

export function AppLoadingCard(): React.JSX.Element {
  return <AuthCard title={t('app.name')} isLargeTitle text={t('state.loading')} />;
}

function reloadPage(): void {
  window.location.reload();
}

/** A read the page depends on failed: trying again reloads the page. */
export function LoadFailedCard(): React.JSX.Element {
  return (
    <AuthCard
      icon={stateIcon(CircleAlert, 'danger')}
      title={t('state.errorTitle')}
      text={t('state.errorText')}
    >
      <Button fullWidth onClick={reloadPage}>
        {t('state.retry')}
      </Button>
    </AuthCard>
  );
}

export function PendingCard({ orgName }: { orgName: string }): React.JSX.Element {
  return (
    <AuthCard
      icon={stateIcon(Clock, 'warn')}
      title={t('join.pendingTitle')}
      text={t('join.pendingText', { org: orgName })}
    >
      <Button variant="secondary" fullWidth onClick={signOutOfApp}>
        {t('auth.signOutOfAccount')}
      </Button>
    </AuthCard>
  );
}
