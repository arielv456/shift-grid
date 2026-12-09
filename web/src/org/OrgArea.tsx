// Everything under `/o/{orgId}`. The user's own membership document decides whether they are let
// in and whether the admin screens are offered; a pending or former member goes back to the landing page.
// Security Rules and the callables enforce the same on the server — this is only the UI's side of it.
import { parseMembership, parseOrg, type Membership, type Org } from '@shift-grid/rules';
import type { User } from 'firebase/auth';
import { CircleOff } from 'lucide-react';
import { Suspense } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router';
import { ChunkBoundary } from '../components/ChunkBoundary.tsx';
import { lazyScreen } from '../lazyScreen.ts';
import { AppLoadingCard, LoadFailedCard } from '../auth/StateCards.tsx';
import { useProfile } from '../auth/useSession.ts';
import { AuthCard, stateIcon } from '../components/AuthCard.tsx';
import { Button } from '../components/Button.tsx';
import { useCollection, useDocument, type Item } from '../data/useFirestore.ts';
import { t } from '../i18n/index.ts';
import { BoardScreen } from '../member/BoardScreen.tsx';
import { HomeScreen } from '../member/HomeScreen.tsx';
import { MemberPeriodLayout } from '../member/MemberPeriodLayout.tsx';
import { PreferencesScreen } from '../member/PreferencesScreen.tsx';
import { SwapsScreen } from '../swaps/SwapsScreen.tsx';
import { AdminWaitingContext, useAdminWaitingQuery } from './adminWaiting.ts';
import { MoreScreen } from './MoreScreen.tsx';
import { OrgContext, useOrg } from './OrgContext.ts';
import { OrgScreen } from './OrgScreen.tsx';

// The admin screens load on first visit: members never download them.
const AutoDraftScreen = lazyScreen(
  () => import('../admin/auto/AutoDraftScreen.tsx'),
  'AutoDraftScreen',
);
const MembersScreen = lazyScreen(
  () => import('../admin/members/MembersScreen.tsx'),
  'MembersScreen',
);
const MemberScreen = lazyScreen(() => import('../admin/members/MemberScreen.tsx'), 'MemberScreen');
const DashboardScreen = lazyScreen(
  () => import('../admin/dashboard/DashboardScreen.tsx'),
  'DashboardScreen',
);
const AdminPeriodLayout = lazyScreen(
  () => import('../admin/overview/AdminPeriodLayout.tsx'),
  'AdminPeriodLayout',
);
const GapScreen = lazyScreen(() => import('../admin/overview/GapScreen.tsx'), 'GapScreen');
const OverviewRedirect = lazyScreen(
  () => import('../admin/overview/OverviewRedirect.tsx'),
  'OverviewRedirect',
);
const PrintScreen = lazyScreen(() => import('../admin/overview/PrintScreen.tsx'), 'PrintScreen');
const LogScreen = lazyScreen(() => import('../admin/log/LogScreen.tsx'), 'LogScreen');
const ReportsScreen = lazyScreen(
  () => import('../admin/reports/ReportsScreen.tsx'),
  'ReportsScreen',
);
const GuideScreen = lazyScreen(() => import('../admin/setup/GuideScreen.tsx'), 'GuideScreen');
const PeriodScreen = lazyScreen(() => import('../admin/periods/PeriodScreen.tsx'), 'PeriodScreen');
const PeriodsScreen = lazyScreen(
  () => import('../admin/periods/PeriodsScreen.tsx'),
  'PeriodsScreen',
);
const SettingsScreen = lazyScreen(
  () => import('../admin/settings/SettingsScreen.tsx'),
  'SettingsScreen',
);

/** While a screen's code loads: the shell with the loading skeleton. */
function ScreenLoading(): React.JSX.Element {
  const isAdminScreen = useLocation().pathname.includes('/admin');
  return (
    <OrgScreen title={t('state.loading')} status="loading" isAdminScreen={isAdminScreen}>
      {null}
    </OrgScreen>
  );
}

/**
 * A disabled org: the member's membership is still active, but the org stops being readable,
 * so the org's own read is denied. Nothing of the org is shown; the user can go to another org.
 */
function DisabledOrg(): React.JSX.Element {
  return (
    <AuthCard
      icon={stateIcon(CircleOff, 'danger')}
      title={t('state.disabledTitle')}
      text={t('state.disabledText')}
    >
      <ToStartButton />
    </AuthCard>
  );
}

function ToStartButton(): React.JSX.Element {
  const navigate = useNavigate();
  const toStart = (): void => {
    void navigate('/orgs');
  };
  return (
    <Button fullWidth onClick={toStart}>
      {t('state.toStart')}
    </Button>
  );
}

/** The org's home, where a route that is not there, or not for this user, leads. */
function OrgHome(): React.JSX.Element {
  const { orgId = '' } = useParams();
  return <Navigate to={`/o/${orgId}`} replace />;
}

/** The admin screens; anyone else is sent to the org's home. */
function AdminOnly(): React.JSX.Element {
  return useOrg().membership.role === 'admin' ? <Outlet /> : <OrgHome />;
}

function ReportsMoved(): React.JSX.Element {
  const { orgId = '' } = useParams();
  return <Navigate to={`/o/${orgId}/admin/log/reports`} replace />;
}

const ORG_ROUTES = (
  <ChunkBoundary>
    <Suspense fallback={<ScreenLoading />}>
      <Routes>
        <Route element={<MemberPeriodLayout />}>
          <Route index element={<HomeScreen />} />
          <Route path="board" element={<BoardScreen />} />
          <Route path="swaps" element={<SwapsScreen />} />
          <Route path="preferences" element={<PreferencesScreen />} />
        </Route>
        <Route path="more" element={<MoreScreen />} />
        <Route path="admin/reports" element={<ReportsMoved />} />
        <Route element={<AdminOnly />}>
          <Route path="admin" element={<DashboardScreen />} />
          {/* A period's page, its gaps and its board share one subscription. */}
          <Route element={<AdminPeriodLayout />}>
            <Route path="admin/periods/:periodId" element={<PeriodScreen />} />
            <Route path="admin/periods/:periodId/shift/:shiftId" element={<GapScreen />} />
            <Route path="admin/periods/:periodId/print" element={<PrintScreen />} />
            <Route path="admin/log/reports" element={<ReportsScreen />} />
          </Route>
          <Route path="admin/overview/*" element={<OverviewRedirect />} />
          <Route path="admin/periods" element={<PeriodsScreen />} />
          <Route path="admin/periods/start" element={<GuideScreen />} />
          <Route path="admin/periods/:periodId/auto" element={<AutoDraftScreen />} />
          <Route path="admin/members" element={<MembersScreen />} />
          <Route path="admin/members/:memberId" element={<MemberScreen />} />
          <Route path="admin/settings" element={<SettingsScreen />} />
          <Route path="admin/log" element={<LogScreen />} />
        </Route>
        <Route path="*" element={<OrgHome />} />
      </Routes>
    </Suspense>
  </ChunkBoundary>
);

/** The user's memberships, theirs in this org, and the org itself once they may read it. */
function useOrgArea(user: User, orgId: string) {
  const memberships = useCollection(`users/${user.uid}/memberships`, parseMembership);
  const mine =
    memberships.status === 'ready' ? memberships.data.find((item) => item.id === orgId) : undefined;
  const isActive = mine?.data.status === 'active';
  // The org document is readable only by an active member, so it is asked for only then.
  const org = useDocument(isActive ? `orgs/${orgId}` : null, parseOrg);
  useProfile(user.uid, isActive ? orgId : undefined);
  return { memberships, mine, isActive, org };
}

export function OrgArea({ user }: { user: User }): React.JSX.Element {
  const { orgId = '' } = useParams();
  const { memberships, mine, isActive, org } = useOrgArea(user, orgId);
  if (memberships.status === 'ready' && !isActive) return <Navigate to="/" replace />;
  if (org.status === 'error' && org.code === 'permission-denied') return <DisabledOrg />;
  if (memberships.status === 'error' || org.status === 'error') return <LoadFailedCard />;
  if (memberships.status !== 'ready' || org.status !== 'ready' || !mine) return <AppLoadingCard />;
  // A disabled org stops being readable; the listener then reports an error, handled above.
  if (org.data === null) return <Navigate to="/" replace />;
  const ready = { orgId, user, mine: mine.data, org: org.data, memberships: memberships.data };
  return <Area {...ready} />;
}

type AreaProps = {
  orgId: string;
  user: User;
  mine: Membership;
  org: Org;
  memberships: Item<Membership>[];
};

function Area({ orgId, user, mine, org, memberships }: AreaProps): React.JSX.Element {
  const waiting = useAdminWaitingQuery(mine.role === 'admin' ? orgId : null);
  const activeOrgs = memberships
    .filter((item) => item.data.status === 'active')
    .map((item) => ({ orgId: item.id, name: item.data.orgName }));
  const value = { orgId, org, membership: mine, user, orgCount: activeOrgs.length, activeOrgs };
  return (
    <OrgContext value={value}>
      <AdminWaitingContext value={waiting}>{ORG_ROUTES}</AdminWaitingContext>
    </OrgContext>
  );
}
