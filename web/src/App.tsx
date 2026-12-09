// Routes: `/join/{token}` and the landing page at the top level, everything inside an org
// under `/o/{orgId}/…`, the super-admin's usage at `/platform` and organizations at `/platform/orgs`
// Signed out → sign-in, except a join link, which keeps its own invitation card. The design-demo and push test pages exist on staging and locally only.
import type { User } from 'firebase/auth';
import { Suspense } from 'react';
import { Navigate, BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { JoinScreen } from './auth/JoinScreen.tsx';
import { Landing } from './auth/Landing.tsx';
import { SignInScreen } from './auth/SignInScreen.tsx';
import { useAuthUser } from './auth/useAuthUser.ts';
import { AuthCard } from './components/AuthCard.tsx';
import { HAS_SPIKE_PAGES } from './config.ts';
import { t } from './i18n/index.ts';
import { ChunkBoundary } from './components/ChunkBoundary.tsx';
import { PageScroll } from './components/PageScroll.tsx';
import { lazyScreen } from './lazyScreen.ts';
import { OrgArea } from './org/OrgArea.tsx';
import { StaleBanner } from './org/OrgScreen.tsx';

// Screens few people open load on first visit.
const DesignDemo = lazyScreen(() => import('./design/DesignDemo.tsx'), 'DesignDemo');
const PlatformScreen = lazyScreen(() => import('./platform/PlatformScreen.tsx'), 'PlatformScreen');
const UsageScreen = lazyScreen(() => import('./platform/UsageScreen.tsx'), 'UsageScreen');
const PushSpike = lazyScreen(() => import('./spike/PushSpike.tsx'), 'PushSpike');

/** While a screen's code loads. */
const loadingCard = <AuthCard title={t('app.name')} isLargeTitle text={t('state.loading')} />;

function SignedIn({ user }: { user: User }): React.JSX.Element {
  return (
    <Routes>
      <Route path="/" element={<Landing user={user} />} />
      <Route path="/orgs" element={<Landing user={user} isChooser />} />
      <Route path="/o/:orgId/*" element={<OrgArea user={user} />} />
      {/* The server and the Rules refuse anyone who is not the super-admin; the screen shows that refusal. */}
      <Route path="/platform" element={<UsageScreen user={user} />} />
      <Route path="/platform/orgs" element={<PlatformScreen user={user} />} />
      {HAS_SPIKE_PAGES && <Route path="/spike/push" element={<PushSpike />} />}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** The "new version" banner on the screens that have no shell (the shells show their own). */
function BannerOutsideShell(): React.ReactNode {
  const { pathname } = useLocation();
  const hasShell = pathname.startsWith('/o/') || pathname.startsWith('/platform');
  return hasShell ? null : <StaleBanner />;
}

function Main(): React.JSX.Element {
  const user = useAuthUser();
  if (user === undefined) {
    return <AuthCard title={t('app.name')} isLargeTitle text={t('state.loading')} />;
  }
  return (
    <>
      <BannerOutsideShell />
      <Routes>
        <Route path="/join/:token" element={<JoinScreen user={user} />} />
        <Route path="*" element={user === null ? <SignInScreen /> : <SignedIn user={user} />} />
      </Routes>
    </>
  );
}

export function App(): React.JSX.Element {
  return (
    <BrowserRouter>
      <PageScroll />
      <ChunkBoundary>
        <Suspense fallback={loadingCard}>
          <Routes>
            {HAS_SPIKE_PAGES && <Route path="/design/*" element={<DesignDemo />} />}
            <Route path="*" element={<Main />} />
          </Routes>
        </Suspense>
      </ChunkBoundary>
    </BrowserRouter>
  );
}
