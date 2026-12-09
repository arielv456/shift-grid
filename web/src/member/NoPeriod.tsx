// "no active period" (design: M02-Home "no period"): what the member's screens show until the admins
// publish a period. Every screen says what it will hold and offers the one thing that can be done now
// a member checks their notifications; an admin gets the next step towards a period — the
// first-period guide, the draft waiting to be published, or the periods list.
import { Bell, Sparkles, UserPlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { ButtonLink } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { usePeriods } from '../data/usePeriods.ts';
import { t, type MessageKey } from '../i18n/index.ts';
import { useOrg } from '../org/OrgContext.ts';
import { OrgScreen } from '../org/OrgScreen.tsx';
import { SIZE } from '../theme/tokens.ts';
import styles from './member.module.css';
import { adminNextStep, type AdminNextStep } from './noPeriodStep.ts';

/** The line above a member screen's title: the org, then the period it is about. */
export const periodContext = (org: string, period: string): string =>
  t('nav.context', { org, period });

export type NoPeriodScreen = 'myShifts' | 'board' | 'swaps' | 'preferences';

const PURPOSE: Record<NoPeriodScreen, MessageKey> = {
  myShifts: 'home.none.purpose.myShifts',
  board: 'home.none.purpose.board',
  swaps: 'home.none.purpose.swaps',
  preferences: 'home.none.purpose.preferences',
};

const STEP_LABEL: Record<AdminNextStep['kind'], MessageKey> = {
  first: 'home.none.admin.start',
  draft: 'home.none.admin.toDraft',
  list: 'home.none.admin.toPeriods',
};

/** The admin's next step towards a period, once the periods are read. */
function useAdminStep(): AdminNextStep | null {
  const { orgId } = useOrg();
  const periods = usePeriods(orgId);
  if (periods.status === 'loading') return null;
  // A failed read still leaves a way on: the periods list shows its own error and retry.
  return adminNextStep(`/o/${orgId}`, periods.status === 'ready' ? periods.data : null);
}

function stepText(step: AdminNextStep): string {
  if (step.kind === 'draft') return t('home.none.admin.draft', { period: step.periodName });
  return t(step.kind === 'first' ? 'home.none.admin.first' : 'home.none.admin.later');
}

/** A line on what can be done now, and the buttons that do it. */
function NextStep({ text, children }: { text: string; children: ReactNode }) {
  return (
    <>
      <p className={styles.secondary}>{text}</p>
      <div className={styles.noPeriodActions}>{children}</div>
    </>
  );
}

function AdminActions(): React.JSX.Element | null {
  const step = useAdminStep();
  if (step === null) return null;
  return (
    <NextStep text={stepText(step)}>
      <StepLink step={step} />
      {step.kind === 'first' && <InviteLink />}
    </NextStep>
  );
}

function StepLink({ step }: { step: AdminNextStep }) {
  return (
    <ButtonLink to={step.to} variant="primary">
      {step.kind === 'first' && <Sparkles size={SIZE.icon} aria-hidden="true" />}
      <span>{t(STEP_LABEL[step.kind])}</span>
    </ButtonLink>
  );
}

function InviteLink() {
  const { orgId } = useOrg();
  return (
    <ButtonLink to={`/o/${orgId}/admin/members?tab=invites`} variant="secondary">
      <UserPlus size={SIZE.icon} aria-hidden="true" />
      <span>{t('home.none.admin.invite')}</span>
    </ButtonLink>
  );
}

function MemberActions(): React.JSX.Element {
  const { orgId } = useOrg();
  return (
    <NextStep text={t('home.none.notify')}>
      <ButtonLink to={`/o/${orgId}/more`} variant="secondary">
        <Bell size={SIZE.icon} aria-hidden="true" />
        <span>{t('home.none.toNotifications')}</span>
      </ButtonLink>
    </NextStep>
  );
}

type Props = { title: string; screen: NoPeriodScreen; children?: ReactNode };

export function NoPeriod({ title, screen, children }: Props): React.JSX.Element {
  return (
    <OrgScreen title={title}>
      <Card>
        <NoPeriodBody screen={screen} />
      </Card>
      {children}
    </OrgScreen>
  );
}

function NoPeriodBody({ screen }: { screen: NoPeriodScreen }) {
  const isAdmin = useOrg().membership.role === 'admin';
  return (
    <div className={styles.noPeriod}>
      <h2 className={styles.headline}>{t('home.none.title')}</h2>
      {/* The home's line speaks of "the admins publishing", so an admin reads only their next step. */}
      {!(isAdmin && screen === 'myShifts') && (
        <p className={styles.secondary}>{t(PURPOSE[screen])}</p>
      )}
      {isAdmin ? <AdminActions /> : <MemberActions />}
    </div>
  );
}
