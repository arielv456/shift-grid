// A personal invite for a member added with no login (design: A04-Members, "edit member"): the link
// connects the record to the Google account of the address typed here, and is shown once.
import { useState } from 'react';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { CopyLink } from '../../components/CopyLink.tsx';
import { TextField } from '../../components/Field.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { createInvite, joinUrl } from './invites.ts';

function useInviteLink(memberId: string) {
  const { orgId } = useOrg();
  const [email, setEmail] = useState('');
  const [url, setUrl] = useState<string | null>(null);
  const action = useAction();
  const create = (): void => {
    action.run(
      () => createInvite({ kind: 'member', memberId, email }, orgId),
      (answer) => {
        setUrl(joinUrl(answer.token));
      },
    );
  };
  return { email, setEmail, url, action, create };
}

type InviteLink = ReturnType<typeof useInviteLink>;

function EmailField({ invite }: { invite: InviteLink }) {
  return (
    <TextField
      label={t('members.personal.email')}
      type="email"
      dir="ltr"
      autoComplete="off"
      value={invite.email}
      onChange={invite.setEmail}
    />
  );
}

function EmailForm({ invite }: { invite: InviteLink }) {
  const { action } = invite;
  return (
    <>
      <EmailField invite={invite} />
      <ErrorLine code={action.errorCode} texts={{ INVALID_INPUT: t('members.personal.invalid') }} />
      <div className={styles.actions}>
        <Button variant="secondary" disabled={action.isBusy} onClick={invite.create}>
          {t('members.personal.create')}
        </Button>
      </div>
    </>
  );
}

function MadeLink({ url }: { url: string }) {
  return (
    <>
      <CopyLink url={url} />
      <p className={styles.muted}>{t('members.personal.once')}</p>
    </>
  );
}

export function PersonalInvite({ memberId }: { memberId: string }): React.JSX.Element {
  const invite = useInviteLink(memberId);
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('members.personal.title')}</h2>
      <p className={styles.muted}>{t('members.personal.text')}</p>
      {invite.url ? <MadeLink url={invite.url} /> : <EmailForm invite={invite} />}
    </Card>
  );
}
