// A new invite for the first admin of an org nobody has joined yet. The server refuses it
// for an org that has an admin; the link is shown once, like every invite link.
import { useState } from 'react';
import { call, type Answer } from '../api/call.ts';
import { ErrorLine } from '../api/ErrorLine.tsx';
import { useAction } from '../api/useAction.ts';
import { Button } from '../components/Button.tsx';
import { CopyLink } from '../components/CopyLink.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useOpen } from '../components/useOpen.ts';
import { t } from '../i18n/index.ts';
import { AdminEmailField, joinLink } from './AdminEmailField.tsx';
import type { OrgRow } from './PlatformScreen.tsx';

type FirstAdminAnswer = Answer<{ inviteToken: string }, 'NOT_FOUND' | 'HAS_ADMIN'>;

/** Making the link; `forget` clears it and the error, for the next time the sheet opens. */
function useInviteLink(orgId: string, email: string) {
  const [link, setLink] = useState<string | null>(null);
  const action = useAction();
  const send = () => call<FirstAdminAnswer>('inviteFirstAdmin', { orgId, firstAdminEmail: email });
  const create = (): void => {
    action.run(send, (answer) => {
      setLink(joinLink(answer.inviteToken));
    });
  };
  const forget = (): void => {
    setLink(null);
    action.clearError();
  };
  return { link, action, create, forget };
}

function useFirstAdminInvite(orgId: string) {
  const opening = useOpen();
  const [email, setEmail] = useState('');
  const { link, action, create, forget } = useInviteLink(orgId, email);
  const close = (): void => {
    opening.close();
    forget();
    setEmail('');
  };
  return { opening, email, setEmail, link, action, create, close };
}

type Invite = ReturnType<typeof useFirstAdminInvite>;

/** For an org nobody has joined yet: the first invite expired, or went to the wrong address. */
export function FirstAdminInvite({ org }: { org: OrgRow }): React.JSX.Element {
  const invite = useFirstAdminInvite(org.orgId);
  return (
    <>
      <Button variant="compact" onClick={invite.opening.open}>
        {t('platform.firstAdmin.open')}
      </Button>
      <InviteSheet orgName={org.name} invite={invite} />
    </>
  );
}

function InviteSheet({ orgName, invite }: { orgName: string; invite: Invite }): React.JSX.Element {
  const { link } = invite;
  return (
    <Sheet
      opened={invite.opening.isOpen}
      onClose={invite.close}
      title={t('platform.firstAdmin.title', { org: orgName })}
      text={t(link === null ? 'platform.firstAdmin.text' : 'platform.firstAdmin.once')}
      {...sheetActions(invite)}
    >
      <InviteBody invite={invite} />
    </Sheet>
  );
}

function InviteBody({ invite }: { invite: Invite }): React.JSX.Element {
  const invalid = t('platform.firstAdmin.invalid');
  return (
    <>
      {invite.link === null ? (
        <AdminEmailField value={invite.email} onChange={invite.setEmail} />
      ) : (
        <CopyLink url={invite.link} />
      )}
      <ErrorLine code={invite.action.errorCode} texts={{ INVALID_INPUT: invalid }} />
    </>
  );
}

/** Before the link: make it, or go back. After: done. */
function sheetActions({ link, action, create, close }: Invite) {
  if (link !== null) return { primary: { label: t('action.done'), onClick: close } };
  const label = action.isBusy ? t('state.saving') : t('platform.firstAdmin.create');
  return {
    primary: { label, disabled: action.isBusy, onClick: create },
    secondary: { label: t('action.back'), onClick: close },
  };
}
