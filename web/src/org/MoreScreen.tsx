// The member's own page (design: M06-Profile): name and phone in this org, notification choices, theme,
// the calendar link, the user's orgs, leaving the org, signing out and deleting the account. The name, phone and
// choices live in `members` and `memberPrivate`, which only the member and the admins read.
import { parseMember, parseMemberPrivate, type MemberDoc } from '@shift-grid/rules';
import { LogOut } from 'lucide-react';
import { useSheetNavigate } from '../components/useSheetNavigate.ts';
import { call } from '../api/call.ts';
import { ErrorLine } from '../api/ErrorLine.tsx';
import { useAction, type Action } from '../api/useAction.ts';
import { signOutOfApp } from '../auth/useGoogleSignIn.ts';
import { CalendarLinkCard } from '../calendar/CalendarLinkCard.tsx';
import { Button } from '../components/Button.tsx';
import { Toast } from '../components/Card.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { useOpen, type Opening } from '../components/useOpen.ts';
import { useToast } from '../components/useToast.ts';
import { pendingStatus, useDocument } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import { useOrg } from './OrgContext.ts';
import { OrgScreen } from './OrgScreen.tsx';
import styles from './org.module.css';
import { DetailsCard } from './profile/DetailsCard.tsx';
import { NotificationsCard } from './profile/NotificationsCard.tsx';
import profile from './profile/profile.module.css';
import { OrgsCard, ThemeCard } from './profile/ThemeAndOrgs.tsx';

type DangerTexts = { title: string; text: string; confirm: string; lastAdmin: string };
type DangerSheetProps = {
  opening: Opening;
  action: Action;
  texts: DangerTexts;
  onConfirm: () => void;
};

/** Closing the sheet forgets the error it showed. */
const closing = (opening: Opening, action: Action) => (): void => {
  opening.close();
  action.clearError();
};

/** A confirmation of something that cannot be undone; the last admin is told why it is refused. */
function DangerSheet({ opening, action, texts, onConfirm }: DangerSheetProps): React.JSX.Element {
  const close = closing(opening, action);
  return (
    <Sheet
      opened={opening.isOpen}
      onClose={close}
      title={texts.title}
      text={texts.text}
      primary={{ label: texts.confirm, danger: true, disabled: action.isBusy, onClick: onConfirm }}
      secondary={{ label: t('action.back'), onClick: close }}
    >
      <ErrorLine code={action.errorCode} texts={{ LAST_ADMIN: texts.lastAdmin }} />
    </Sheet>
  );
}

const deleteTexts = (): DangerTexts => ({
  title: t('profile.deleteTitle'),
  text: t('profile.deleteText'),
  confirm: t('profile.deleteConfirm'),
  lastAdmin: t('profile.deleteLastAdmin'),
});

/** The account goes for good; the sheet says what happens and how long backups keep it. */
function DeleteAccount(): React.JSX.Element {
  const opening = useOpen();
  const removal = useAction();
  const confirm = (): void => {
    removal.run(() => call('deleteMyAccount', { isConfirmed: true }), signOutOfApp);
  };
  return (
    <>
      <button type="button" className={profile.deleteLink} onClick={opening.open}>
        {t('profile.deleteAccount')}
      </button>
      <DangerSheet opening={opening} action={removal} texts={deleteTexts()} onConfirm={confirm} />
    </>
  );
}

const leaveTexts = (org: string): DangerTexts => ({
  title: t('profile.leaveTitle', { org }),
  text: t('profile.leaveText'),
  confirm: t('profile.leaveConfirm'),
  lastAdmin: t('profile.lastAdmin'),
});

function useLeave() {
  const { orgId } = useOrg();
  const navigate = useSheetNavigate();
  const leave = useAction();
  const confirm = (): void => {
    leave.run(
      () => call('leaveOrg', { isConfirmed: true }, { orgId }),
      () => {
        navigate('/', { replace: true });
      },
    );
  };
  return { leave, confirm };
}

function LeaveOrg(): React.JSX.Element {
  const { org } = useOrg();
  const opening = useOpen();
  const { leave, confirm } = useLeave();
  const texts = leaveTexts(org.name);
  return (
    <>
      <Button variant="secondary" danger fullWidth onClick={opening.open}>
        {t('profile.leave', { org: org.name })}
      </Button>
      <DangerSheet opening={opening} action={leave} texts={texts} onConfirm={confirm} />
    </>
  );
}

function LeaveAndSignOut(): React.JSX.Element {
  return (
    <div className={profile.account}>
      <LeaveOrg />
      <Button variant="secondary" fullWidth onClick={signOutOfApp}>
        <LogOut size={SIZE.iconMedium} aria-hidden="true" />
        {t('auth.signOutOfAccount')}
      </Button>
      <DeleteAccount />
    </div>
  );
}

function useOwnDocuments() {
  const { orgId, membership } = useOrg();
  const { memberId } = membership;
  const member = useDocument(`orgs/${orgId}/members/${memberId}`, parseMember);
  const secret = useDocument(`orgs/${orgId}/memberPrivate/${memberId}`, parseMemberPrivate);
  return { member, secret };
}

export function MoreScreen(): React.JSX.Element {
  const { member, secret } = useOwnDocuments();
  const [toast, setToast] = useToast();
  if (member.status !== 'ready' || secret.status !== 'ready' || !member.data || !secret.data) {
    return <OrgScreen title={t('profile.title')} status={pendingStatus(member, secret)} />;
  }
  return (
    <OrgScreen title={t('profile.title')} toast={toast && <Toast>{toast}</Toast>}>
      <div className={styles.grid2}>
        <DetailsColumn member={member.data} secret={secret.data} onToast={setToast} />
        <AccountColumn />
      </div>
    </OrgScreen>
  );
}

type DetailsColumnProps = {
  member: MemberDoc;
  secret: ReturnType<typeof parseMemberPrivate>;
  onToast: (text: string) => void;
};

function DetailsColumn({ member, secret, onToast }: DetailsColumnProps): React.JSX.Element {
  const saved = (): void => {
    onToast(t('state.saved'));
  };
  return (
    <div className={profile.column}>
      <DetailsCard member={member} secret={secret} onSaved={saved} />
      <NotificationsCard prefs={secret.notificationPrefs} onSaved={saved} />
    </div>
  );
}

function AccountColumn(): React.JSX.Element {
  return (
    <div className={profile.column}>
      <ThemeCard />
      <CalendarLinkCard title={t('calendar.title')} text={t('calendar.text')} />
      <OrgsCard />
      <LeaveAndSignOut />
    </div>
  );
}
