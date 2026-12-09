// Joining through a link (design: M01-Auth — invite, personal invite, pending approval, link
// expired). The org's name is shown only after sign-in, to someone holding a usable link.
// Someone who signed in from this page asked to join by doing so, so the join follows at once; someone
// who was already signed in confirms with a button.
import { parseMembership, type Invite } from '@shift-grid/rules';
import { useMutation, useQuery, type UseMutationResult } from '@tanstack/react-query';
import type { User } from 'firebase/auth';
import { CircleAlert } from 'lucide-react';
import { Navigate, useParams } from 'react-router';
import { call, type Answer } from '../api/call.ts';
import { errorText } from '../api/errors.ts';
import { AuthCard, stateIcon } from '../components/AuthCard.tsx';
import { Button, ButtonLink } from '../components/Button.tsx';
import { InlineError } from '../components/States.tsx';
import { useDocument } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { SignInScreen } from './SignInScreen.tsx';
import { PendingCard } from './StateCards.tsx';

type InviteCode = 'INVITE_NOT_FOUND' | 'INVITE_EXPIRED' | 'INVITE_REVOKED' | 'INVITE_FULL';
type Preview = Answer<
  {
    orgId: string;
    orgName: string;
    kind: Invite['kind'];
    membership: 'active' | 'pending' | 'left' | null;
  },
  InviteCode
>;
type Redeem = Answer<
  { orgId: string; status: 'pending' | 'active' },
  InviteCode | 'JOIN_LIMIT' | 'ALREADY_LINKED' | 'ALREADY_MEMBER'
>;
type Joining = UseMutationResult<Redeem, Error, void>;

const DEAD_LINK_CODES: readonly string[] = [
  'INVITE_NOT_FOUND',
  'INVITE_EXPIRED',
  'INVITE_REVOKED',
  'INVITE_FULL',
  'INVALID_INPUT',
];

/** Set when the user starts a sign-in from a join link, so the join can follow the redirect back. */
const INTENT_KEY = 'shift-grid.join';

function takeIntent(token: string): boolean {
  const isMine = sessionStorage.getItem(INTENT_KEY) === token;
  // Read once and dropped, whichever link this is: the token never stays in storage (isolation review).
  sessionStorage.removeItem(INTENT_KEY);
  return isMine;
}

const redeem = (token: string): Promise<Redeem> => call<Redeem>('redeemInvite', { token });

type Opened = { preview: Preview; redeemed: Redeem | null };

/** Looks at the invite and, when the user came here to join, joins. */
async function openInvite(token: string): Promise<Opened> {
  const preview = await call<Preview>('previewInvite', { token });
  const shouldJoin = takeIntent(token) && preview.ok && preview.membership !== 'active';
  const isWaiting = preview.ok && preview.membership === 'pending';
  return { preview, redeemed: shouldJoin && !isWaiting ? await redeem(token) : null };
}

function DeadLink(): React.JSX.Element {
  return (
    <AuthCard
      icon={stateIcon(CircleAlert, 'danger')}
      title={t('join.expiredTitle')}
      text={t('join.expiredText')}
    />
  );
}

type ProblemProps = { code: string; onRetry?: () => void };

function Problem({ code, onRetry }: ProblemProps): React.JSX.Element {
  return (
    <AuthCard
      icon={stateIcon(CircleAlert, 'danger')}
      title={t('join.problemTitle')}
      text={errorText(code)}
    >
      {onRetry && <RetryButton onRetry={onRetry} />}
      <ButtonLink to="/" variant="secondary" fullWidth>
        {t('join.toHome')}
      </ButtonLink>
    </AuthCard>
  );
}

function RetryButton({ onRetry }: { onRetry: () => void }): React.JSX.Element {
  return (
    <Button fullWidth onClick={onRetry}>
      {t('state.retry')}
    </Button>
  );
}

/** A link that can no longer be used says so; any other refusal explains itself. */
function Failed(props: ProblemProps): React.JSX.Element {
  return DEAD_LINK_CODES.includes(props.code) ? <DeadLink /> : <Problem {...props} />;
}

/** The invite, the join, and the user's own membership document, which moves the page on approval. */
function useJoin(user: User, token: string) {
  const opened = useQuery({
    queryKey: ['invite', user.uid, token],
    queryFn: () => openInvite(token),
    staleTime: Infinity,
    retry: false,
  });
  const join: Joining = useMutation({ mutationFn: () => redeem(token) });
  const preview = opened.data?.preview;
  const path = preview?.ok ? `users/${user.uid}/memberships/${preview.orgId}` : null;
  const membership = useDocument(path, parseMembership);
  return { opened, join, membership };
}

function SignedInJoin({ user, token }: { user: User; token: string }): React.JSX.Element {
  const { opened, join, membership } = useJoin(user, token);
  const preview = opened.data?.preview;
  if (!preview) return <AuthCard title={t('join.checkingTitle')} text={t('state.loading')} />;
  if (!preview.ok) return <Failed code={preview.code} onRetry={() => void opened.refetch()} />;
  const redeemed = join.data ?? opened.data?.redeemed ?? null;
  const liveStatus = membership.status === 'ready' ? membership.data?.status : undefined;
  const status = liveStatus ?? (redeemed?.ok ? redeemed.status : preview.membership);
  if (status === 'active') return <Navigate to={`/o/${preview.orgId}`} replace />;
  if (status === 'pending') return <PendingCard orgName={preview.orgName} />;
  if (redeemed && !redeemed.ok) return <Failed code={redeemed.code} />;
  return <JoinCard preview={preview} join={join} />;
}

type JoinCardProps = { preview: Extract<Preview, { ok: true }>; join: Joining };

function JoinCard({ preview, join }: JoinCardProps): React.JSX.Element {
  const isPersonal = preview.kind !== 'org';
  return (
    <AuthCard
      eyebrow={isPersonal ? t('join.personalEyebrow') : t('join.eyebrow')}
      title={preview.orgName}
      isLargeTitle
      text={isPersonal ? t('join.personalText') : t('join.text')}
    >
      {join.isError && <InlineError>{errorText('NETWORK')}</InlineError>}
      <JoinButton join={join} />
    </AuthCard>
  );
}

function JoinButton({ join }: { join: Joining }): React.JSX.Element {
  const mutate = (): void => {
    join.mutate();
  };
  return (
    <Button fullWidth disabled={join.isPending} onClick={mutate}>
      {join.isPending ? t('join.joining') : t('join.join')}
    </Button>
  );
}

export function JoinScreen({ user }: { user: User | null }): React.JSX.Element {
  const { token = '' } = useParams();
  const remember = (): void => {
    sessionStorage.setItem(INTENT_KEY, token);
  };
  if (user === null) return <SignInScreen isInvite onBeforeSignIn={remember} />;
  return <SignedInJoin key={token} user={user} token={token} />;
}
