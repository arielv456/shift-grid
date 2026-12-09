// The pieces of the invites tab: the sheet that makes a new join link, revoking and sharing.
import { Share2 } from 'lucide-react';
import { useState } from 'react';
import { call, type Answer } from '../../api/call.ts';
import { ErrorLine } from '../../api/ErrorLine.tsx';
import { useAction } from '../../api/useAction.ts';
import { Button } from '../../components/Button.tsx';
import { TextField } from '../../components/Field.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { SIZE } from '../../theme/tokens.ts';
import { createInvite, joinUrl } from './invites.ts';

type RevokeAnswer = Answer<object, 'NOT_FOUND'>;

const DEFAULT_DAYS = '7';

/** Offers the device's own share sheet where there is one; the link goes nowhere by itself. */
export function ShareButton({ url }: { url: string }): React.JSX.Element | null {
  if (typeof navigator.share !== 'function') return null;
  const share = (): void => {
    // The user closing the share sheet is not a failure.
    navigator.share({ url }).catch(() => undefined);
  };
  return (
    <Button variant="compact" onClick={share}>
      <Share2 size={SIZE.iconSmall} aria-hidden="true" />
      <span>{t('action.share')}</span>
    </Button>
  );
}

const linkInput = (days: string, maxUses: string) => ({
  kind: 'org',
  days: Number(days),
  maxUses: maxUses.trim() === '' ? null : Number(maxUses),
});

function useNewLink(onCreated: (url: string) => void) {
  const { orgId } = useOrg();
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [maxUses, setMaxUses] = useState('');
  const action = useAction();
  const create = (): void => {
    action.run(
      () => createInvite(linkInput(days, maxUses), orgId),
      (answer) => {
        onCreated(joinUrl(answer.token));
      },
    );
  };
  return { days, setDays, maxUses, setMaxUses, action, create };
}

type NewLink = ReturnType<typeof useNewLink>;

const NUMBER = { type: 'number', inputMode: 'numeric', min: 1 } as const;

function DaysField({ link }: { link: NewLink }) {
  return (
    <TextField
      label={t('members.invites.new.days')}
      {...NUMBER}
      value={link.days}
      onChange={link.setDays}
    />
  );
}

function MaxUsesField({ link }: { link: NewLink }) {
  return (
    <TextField
      label={t('members.invites.new.maxUses')}
      hint={t('members.invites.new.maxUsesHint')}
      {...NUMBER}
      value={link.maxUses}
      onChange={link.setMaxUses}
    />
  );
}

const linkSheet = ({ action, create }: NewLink) => ({
  title: t('members.invites.new.title'),
  text: t('members.invites.new.text'),
  primary: {
    label: action.isBusy ? t('state.saving') : t('members.invites.new.create'),
    onClick: create,
  },
});

const linkErrors = () => ({ INVALID_INPUT: t('members.invites.new.invalid') });

type NewLinkProps = { opened: boolean; onClose: () => void; onCreated: (url: string) => void };

export function NewLinkSheet({ opened, onClose, onCreated }: NewLinkProps): React.JSX.Element {
  const link = useNewLink(onCreated);
  return (
    <Sheet
      opened={opened}
      onClose={onClose}
      {...linkSheet(link)}
      secondary={{ label: t('action.back'), onClick: onClose }}
    >
      <DaysField link={link} />
      <MaxUsesField link={link} />
      <ErrorLine code={link.action.errorCode} texts={linkErrors()} />
    </Sheet>
  );
}

/** The first refusal among the answers, if any. */
async function revokeAll(inviteIds: string[], orgId: string): Promise<string | undefined> {
  const answers = await Promise.all(
    inviteIds.map((inviteId) => call<RevokeAnswer>('revokeInvite', { inviteId }, { orgId })),
  );
  return answers.flatMap((answer) => (answer.ok ? [] : [answer.code]))[0];
}

export type Revoking = { onRevoked: () => void; onError: (code: string) => void };
type RevokeProps = Revoking & { inviteIds: string[]; label: string };

function useRevoke({ inviteIds, onRevoked, onError }: RevokeProps) {
  const { orgId } = useOrg();
  const [isBusy, setIsBusy] = useState(false);
  const revoke = (): void => {
    setIsBusy(true);
    void revokeAll(inviteIds, orgId).then((code) => {
      setIsBusy(false);
      if (code === undefined) onRevoked();
      else onError(code);
    });
  };
  return { isBusy, revoke };
}

/** Revokes one invite, or every join link that still works, so "revoke the link" leaves none behind. */
export function RevokeButton(props: RevokeProps): React.JSX.Element {
  const { isBusy, revoke } = useRevoke(props);
  return (
    <Button variant="compact" danger busy={isBusy} onClick={revoke}>
      {props.label}
    </Button>
  );
}
