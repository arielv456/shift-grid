// The frame every screen inside an org shares: the shell with the member tabs, the admin group for
// admins, the "new version" banner, and the loading and error states of the screen's own data.
import { ArrowRightLeft, Calendar, CircleUserRound, Shield, SquareCheckBig } from 'lucide-react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useIsClientStale } from '../api/stale-client.ts';
import { useProfile } from '../auth/useSession.ts';
import { AppShell, type AdminNav, type NavItem } from '../components/AppShell.tsx';
import { LoadError, OfflineBar, Skeleton, UpdateBanner } from '../components/States.tsx';
import { useOnline } from '../data/useOnline.ts';
import { t } from '../i18n/index.ts';
import { PLATFORM_ITEMS } from '../platform/platformNav.tsx';
import { SIZE } from '../theme/tokens.ts';
import { ADMIN_SECTIONS, adminParent, type AdminSection } from './adminSections.tsx';
import { useAdminWaiting, waitingCount } from './adminWaiting.ts';
import { useOrg } from './OrgContext.ts';

const icon = { size: SIZE.icon, 'aria-hidden': true } as const;

function reload(): void {
  window.location.reload();
}

/** The `STALE_CLIENT` banner; nothing when the build is current. */
export function StaleBanner(): ReactNode {
  const isStale = useIsClientStale();
  if (!isStale) return null;
  return (
    <UpdateBanner text={t('state.updateText')} actionLabel={t('state.refresh')} onAction={reload} />
  );
}

/** The offline bar; nothing while there is a connection. */
function ConnectionBar(): ReactNode {
  const isOnline = useOnline();
  return isOnline ? null : <OfflineBar text={t('state.offline')} />;
}

const BANNER = (
  <>
    <StaleBanner />
    <ConnectionBar />
  </>
);

type Status = 'loading' | 'error' | 'ready';

type OrgScreenProps = {
  title: string;
  /** The line above the title; the org's name unless the screen is about a period. */
  context?: string;
  /** An admin screen: on a phone, a link back to the admin home or the section above it. */
  isAdminScreen?: boolean;
  /** The screen draws its own back link (gap filling, the auto-assign draft), so the shell draws none. */
  hasOwnBackLink?: boolean;
  /** The state of the data the screen cannot be drawn without. */
  status?: Status;
  toast?: ReactNode;
  /** None while the screen is loading or failed. */
  children?: ReactNode;
};

type StatusProps = { title: string; status: Status; isAdminScreen?: boolean };

/** A screen that shows only its loading or error state, before there is anything to put in it. */
export function StatusScreen({
  title,
  status,
  isAdminScreen = true,
}: StatusProps): React.JSX.Element {
  return (
    <OrgScreen title={title} isAdminScreen={isAdminScreen} status={status}>
      {null}
    </OrgScreen>
  );
}

export function OrgScreen(props: OrgScreenProps): React.JSX.Element {
  const { status = 'ready', children } = props;
  return (
    <AppShell {...useShellProps(props)}>
      <ScreenBody status={status}>{children}</ScreenBody>
    </AppShell>
  );
}

function useShellProps(props: OrgScreenProps) {
  const { orgId, org, user } = useOrg();
  return {
    ...fixedShellProps(),
    items: memberItems(`/o/${orgId}`),
    admin: useAdminNav(props),
    groups: usePlatformGroups(),
    orgName: org.name,
    userName: user.displayName ?? '',
    context: props.context ?? org.name,
    title: props.title,
    toast: props.toast,
  };
}

const fixedShellProps = () => ({
  navLabel: t('nav.label'),
  appName: t('app.name'),
  banner: BANNER,
});

type ShortTab = 'myShifts' | 'board' | 'more';

/** A member tab with its bottom-bar word; the swaps label is one word already. */
const shortTab = (to: string, key: ShortTab, tabIcon: React.JSX.Element): NavItem => ({
  to,
  label: t(`nav.${key}`),
  shortLabel: t(`nav.short.${key}`),
  icon: tabIcon,
});

const memberItems = (base: string): NavItem[] => [
  {
    ...shortTab(base, 'myShifts', <SquareCheckBig {...icon} />),
    alsoCurrentOn: [`${base}/preferences`],
  },
  shortTab(`${base}/board`, 'board', <Calendar {...icon} />),
  { to: `${base}/swaps`, label: t('nav.swaps'), icon: <ArrowRightLeft {...icon} /> },
  shortTab(`${base}/more`, 'more', <CircleUserRound {...icon} />),
];

/** The super-admin's group in the side menu. */
function usePlatformGroups() {
  const { orgId, user } = useOrg();
  // The same query OrgArea made on entering the org, so this reads the cache.
  const profile = useProfile(user.uid, orgId);
  const isPlatformAdmin = profile.status === 'ready' && profile.data.isPlatformAdmin;
  return isPlatformAdmin ? [{ label: t('platform.role'), items: PLATFORM_ITEMS }] : undefined;
}

function useAdminNav(props: OrgScreenProps): AdminNav | undefined {
  const { isAdminScreen = false, hasOwnBackLink = false } = props;
  const { orgId, membership } = useOrg();
  const { pathname } = useLocation();
  const count = waitingCount(useAdminWaiting());
  if (membership.role !== 'admin') return undefined;
  const adminBase = `/o/${orgId}/admin`;
  const parent = isAdminScreen && !hasOwnBackLink ? adminParent(pathname, adminBase) : null;
  return adminNavOf(adminBase, count, parent);
}

type Parent = ReturnType<typeof adminParent>;

function adminNavOf(adminBase: string, count: number, parent: Parent): AdminNav {
  // The badge carries its number in the item's accessible name.
  const badge = { count, label: t('nav.waiting', { count }) };
  return {
    label: t('nav.admin'),
    tab: { to: adminBase, label: t('nav.admin'), icon: <Shield {...icon} />, end: false, badge },
    items: ADMIN_SECTIONS.map((section) => sectionItem(section, adminBase, badge)),
    back: parent && backLinkOf(parent),
  };
}

function sectionItem(section: AdminSection, adminBase: string, badge: NavItem['badge']): NavItem {
  const { key, path, Icon, end } = section;
  return {
    to: path === '' ? adminBase : `${adminBase}/${path}`,
    label: t(`nav.${key}`),
    icon: <Icon {...icon} />,
    end,
    ...(key === 'dashboard' ? { badge } : {}),
  };
}

const backLinkOf = (parent: NonNullable<Parent>) => ({
  to: parent.to,
  label: t('nav.backTo', {
    name: parent.key === 'dashboard' ? t('nav.admin') : t(`nav.${parent.key}`),
  }),
});

function ScreenBody({ status, children }: { status: Status; children: ReactNode }): ReactNode {
  if (status === 'loading') return <Skeleton label={t('state.loading')} />;
  if (status === 'error') return <LoadError onRetry={reload} />;
  return children;
}
