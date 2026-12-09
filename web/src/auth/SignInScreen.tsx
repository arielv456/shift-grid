// Sign-in (design: M01-Auth, state "sign-in"; on a join link, state "invite").
import { LogIn } from 'lucide-react';
import { AuthCard } from '../components/AuthCard.tsx';
import { Button } from '../components/Button.tsx';
import { InlineError } from '../components/States.tsx';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import { useGoogleSignIn } from './useGoogleSignIn.ts';

type SignInScreenProps = {
  /** Set on a join link: the card invites instead of introducing the product. */
  isInvite?: boolean;
  /** Runs just before the redirect to Google, for example to remember why the user is signing in. */
  onBeforeSignIn?: () => void;
};

export function SignInScreen(props: SignInScreenProps): React.JSX.Element {
  const { isInvite = false, onBeforeSignIn } = props;
  const { signIn, isRedirecting, hasError } = useGoogleSignIn();
  const start = (): void => {
    onBeforeSignIn?.();
    signIn();
  };
  return (
    <AuthCard {...cardOf(isInvite)}>
      {hasError && <InlineError>{t('auth.error')}</InlineError>}
      <SignInButton isInvite={isInvite} isRedirecting={isRedirecting} onClick={start} />
    </AuthCard>
  );
}

const cardOf = (isInvite: boolean) => ({
  title: isInvite ? t('join.invitedTitle') : t('app.name'),
  isLargeTitle: !isInvite,
  text: isInvite ? t('join.invitedText') : t('auth.tagline'),
  note: isInvite ? t('join.privacyNote') : t('auth.privacyNote'),
});

type SignInButtonProps = { isInvite: boolean; isRedirecting: boolean; onClick: () => void };

function SignInButton({ isInvite, isRedirecting, onClick }: SignInButtonProps): React.JSX.Element {
  const label = isInvite ? t('join.signInAndJoin') : t('auth.signInWithGoogle');
  return (
    <Button fullWidth disabled={isRedirecting} onClick={onClick}>
      <LogIn size={SIZE.icon} aria-hidden="true" />
      <span>{isRedirecting ? t('auth.signingIn') : label}</span>
    </Button>
  );
}
