// Where a signed-in user lands: one org → straight in; several → the last one used, or a
// list to choose from; none yet → "waiting for approval" or "ask for a join link" (design: M01-Auth).
import type { User } from 'firebase/auth';
import { Building2 } from 'lucide-react';
import { Navigate } from 'react-router';
import { AuthCard, stateIcon } from '../components/AuthCard.tsx';
import { Button, ButtonLink } from '../components/Button.tsx';
import { t } from '../i18n/index.ts';
import { AppLoadingCard, LoadFailedCard, PendingCard } from './StateCards.tsx';
import { signOutOfApp } from './useGoogleSignIn.ts';
import { useSession, type Session } from './useSession.ts';

type LandingProps = {
  user: User;
  /** The org list was asked for by name (`/orgs`), so nothing redirects away from it. */
  isChooser?: boolean;
};

export function Landing({ user, isChooser = false }: LandingProps): React.JSX.Element {
  const session = useSession(user.uid);
  if (session.status === 'loading') return <AppLoadingCard />;
  if (session.status === 'error') return <LoadFailedCard />;
  const target = isChooser ? null : landingOf(session.data);
  if (target !== null) return <Navigate to={target} replace />;
  const { active, pending, isPlatformAdmin } = session.data;
  if (active.length > 0 || isPlatformAdmin) return <OrgChooser {...session.data} />;
  const [waiting] = pending;
  return waiting ? <PendingCard orgName={waiting.data.orgName} /> : <NoOrg />;
}

/** Where the user goes without choosing: their only org, the last one used, or the platform. */
function landingOf({ active, lastOrgId, isPlatformAdmin }: Session): string | null {
  const [only] = active;
  if (active.length === 1 && only && !isPlatformAdmin) return `/o/${only.id}`;
  const last = active.find((item) => item.id === lastOrgId);
  if (last) return `/o/${last.id}`;
  return active.length === 0 && isPlatformAdmin ? '/platform' : null;
}

function OrgChooser({ active, isPlatformAdmin }: Session): React.JSX.Element {
  return (
    <AuthCard title={t('orgs.chooseTitle')} text={t('orgs.chooseText')}>
      {active.map((item) => (
        <OrgLink key={item.id} item={item} />
      ))}
      {isPlatformAdmin && (
        <ButtonLink to="/platform" variant="secondary" fullWidth>
          {t('platform.role')}
        </ButtonLink>
      )}
      <SignOutButton variant="quiet" />
    </AuthCard>
  );
}

function OrgLink({ item }: { item: Session['active'][number] }): React.JSX.Element {
  return (
    <ButtonLink to={`/o/${item.id}`} variant="secondary" fullWidth>
      {item.data.orgName}
    </ButtonLink>
  );
}

function NoOrg(): React.JSX.Element {
  return (
    <AuthCard
      icon={stateIcon(Building2, 'muted')}
      title={t('join.noOrgTitle')}
      text={t('join.noOrgText')}
    >
      <SignOutButton variant="secondary" />
    </AuthCard>
  );
}

function SignOutButton({ variant }: { variant: 'quiet' | 'secondary' }): React.JSX.Element {
  return (
    <Button variant={variant} fullWidth onClick={signOutOfApp}>
      {t('auth.signOutOfAccount')}
    </Button>
  );
}
