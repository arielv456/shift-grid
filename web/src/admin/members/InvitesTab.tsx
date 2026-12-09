// Invites (design: A04-Members, state "invites"): the org's join link and the personal invites.
// A link's token is never stored, so the full link is on screen only right after it was made;
// afterwards the card shows that a link exists, how it was used, and lets the admin revoke or replace it.
import {
  formatInstantDate,
  formatInstantDayDate,
  inviteProblem,
  type Invite,
  type MemberDoc,
} from '@shift-grid/rules';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { errorText } from '../../api/errors.ts';
import { Button } from '../../components/Button.tsx';
import { Card } from '../../components/Card.tsx';
import { CopyLink } from '../../components/CopyLink.tsx';
import { InlineError } from '../../components/States.tsx';
import { useOpen } from '../../components/useOpen.ts';
import type { Item } from '../../data/useFirestore.ts';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import styles from '../../org/org.module.css';
import { SIZE } from '../../theme/tokens.ts';
import { NewLinkSheet, RevokeButton, ShareButton, type Revoking } from './InviteParts.tsx';
import { joinUrl } from './invites.ts';

const MASKED_TOKEN = '••••••••';

const STATUS_KEY: Record<'usable' | 'used' | 'revoked' | 'expired', MessageKey> = {
  usable: 'members.invites.unused',
  used: 'members.invites.used',
  revoked: 'members.invites.revoked',
  expired: 'members.invites.expired',
};

function statusOf(invite: Invite, now: number): keyof typeof STATUS_KEY {
  const problem = inviteProblem(invite, now);
  if (problem === null) return 'usable';
  return problem === 'full' ? 'used' : problem;
}

type OnToast = (text: string) => void;
type Link = Item<Invite> | undefined;

function LinkShown({ freshUrl }: { freshUrl: string | null }) {
  if (freshUrl) return <CopyLink url={freshUrl} />;
  return <div className={styles.link}>{joinUrl(MASKED_TOKEN)}</div>;
}

const linkMeta = (link: Link, timeZone: string): string =>
  link
    ? t('members.invites.linkMeta', {
        until: formatInstantDayDate(link.data.expiresAt, timeZone),
        uses: link.data.uses,
        max: link.data.maxUses ?? 0,
      })
    : t('members.invites.noLinkText');

function LinkMeta({ link, freshUrl }: { link: Link; freshUrl: string | null }) {
  const { org } = useOrg();
  return (
    <>
      <p className={styles.muted}>{linkMeta(link, org.timezone)}</p>
      {link && !freshUrl && <p className={styles.muted}>{t('members.invites.hiddenText')}</p>}
    </>
  );
}

function NewLinkButton({ hasLink, onClick }: { hasLink: boolean; onClick: () => void }) {
  return (
    <Button variant="compact" onClick={onClick}>
      <Plus size={SIZE.iconSmall} aria-hidden="true" />
      <span>{t(hasLink ? 'members.invites.another' : 'members.invites.new.title')}</span>
    </Button>
  );
}

function RevokeLinks({ links, ...revoking }: Revoking & { links: Item<Invite>[] }) {
  if (links.length === 0) return null;
  return (
    <RevokeButton
      inviteIds={links.map((item) => item.id)}
      label={t('members.invites.revokeLink', { count: links.length })}
      {...revoking}
    />
  );
}

type LinkProps = Revoking & {
  links: Item<Invite>[];
  freshUrl: string | null;
  onCreate: () => void;
};

function LinkActions({ links, freshUrl, onCreate, ...revoking }: LinkProps) {
  const [link] = links;
  return (
    <div className={styles.actions}>
      {link && freshUrl && <ShareButton url={freshUrl} />}
      <NewLinkButton hasLink={link !== undefined} onClick={onCreate} />
      <RevokeLinks links={links} {...revoking} />
    </div>
  );
}

function LinkCard(props: LinkProps) {
  const [link] = props.links;
  return (
    <Card>
      <h2 className={styles.cardTitle}>
        {t(link ? 'members.invites.linkTitle' : 'members.invites.noLinkTitle')}
      </h2>
      {link && <LinkShown freshUrl={props.freshUrl} />}
      <LinkMeta link={link} freshUrl={props.freshUrl} />
      <LinkActions {...props} />
    </Card>
  );
}

type Members = Item<MemberDoc>[];

const invitedName = (invite: Invite, members: Members): string =>
  members.find((item) => item.id === invite.memberId)?.data.displayName ??
  t('members.invites.firstAdmin');

const sentText = (invite: Invite, members: Members, timeZone: string): string =>
  t('members.invites.sent', {
    name: invitedName(invite, members),
    date: formatInstantDate(invite.createdAt, timeZone),
  });

type PersonalProps = Revoking & { members: Members; now: number };

function PersonalRow({ item, members, now, ...revoking }: PersonalProps & { item: Item<Invite> }) {
  const { org } = useOrg();
  const status = statusOf(item.data, now);
  return (
    <li className={styles.rowItem}>
      <span className={styles.rowName}>
        {sentText(item.data, members, org.timezone)}
        <span className={styles.rowMeta}>{t(STATUS_KEY[status])}</span>
      </span>
      {status === 'usable' && (
        <RevokeButton inviteIds={[item.id]} label={t('members.invites.revoke')} {...revoking} />
      )}
    </li>
  );
}

function PersonalCard({ personal, ...rest }: PersonalProps & { personal: Item<Invite>[] }) {
  return (
    <Card>
      <h2 className={styles.cardTitle}>{t('members.invites.personalTitle')}</h2>
      <p className={styles.muted}>{t('members.invites.personalText')}</p>
      {personal.length > 0 && (
        <ul className={styles.rows}>
          {personal.map((item) => (
            <PersonalRow key={item.id} item={item} {...rest} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function useInvitesState() {
  // One reading of the clock per visit: enough to tell a live link from an expired one.
  const [now] = useState(() => Date.now());
  const creating = useOpen();
  const [freshUrl, setFreshUrl] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  return { now, creating, freshUrl, setFreshUrl, errorCode, setErrorCode };
}

type InvitesState = ReturnType<typeof useInvitesState>;

function splitInvites(invites: Item<Invite>[], now: number) {
  const newestFirst = [...invites].sort((a, b) => b.data.createdAt - a.data.createdAt);
  const isLiveLink = (item: Item<Invite>): boolean =>
    item.data.kind === 'org' && statusOf(item.data, now) === 'usable';
  return {
    links: newestFirst.filter(isLiveLink),
    personal: newestFirst.filter((item) => item.data.kind !== 'org'),
  };
}

const revokedOf = (state: InvitesState, onToast: OnToast) => (): void => {
  state.setFreshUrl(null);
  onToast(t('members.invites.revokedToast'));
};

function CreateLink({ state, onToast }: { state: InvitesState; onToast: OnToast }) {
  const { creating } = state;
  const created = (url: string): void => {
    creating.close();
    state.setFreshUrl(url);
    onToast(t('members.invites.created'));
  };
  return <NewLinkSheet opened={creating.isOpen} onClose={creating.close} onCreated={created} />;
}

type InvitesTabProps = { invites: Item<Invite>[]; members: Members; onToast: OnToast };

export function InvitesTab({ invites, members, onToast }: InvitesTabProps): React.JSX.Element {
  const state = useInvitesState();
  const { links, personal } = splitInvites(invites, state.now);
  const revoking = { onRevoked: revokedOf(state, onToast), onError: state.setErrorCode };
  const link = { links, freshUrl: state.freshUrl, onCreate: state.creating.open };
  return (
    <>
      {state.errorCode && <InlineError>{errorText(state.errorCode)}</InlineError>}
      <LinkCard {...link} {...revoking} />
      <PersonalCard personal={personal} members={members} now={state.now} {...revoking} />
      <CreateLink state={state} onToast={onToast} />
    </>
  );
}
