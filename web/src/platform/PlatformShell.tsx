// The super-admin area's page: its own menu and no org.
import type { User } from 'firebase/auth';
import type { ReactNode } from 'react';
import { AppShell } from '../components/AppShell.tsx';
import { t } from '../i18n/index.ts';
import { StaleBanner } from '../org/OrgScreen.tsx';
import { PLATFORM_NAV } from './platformNav.tsx';

type PlatformShellProps = { user: User; title: string; toast?: ReactNode; children: ReactNode };

const fixedProps = () => ({
  navLabel: t('nav.label'),
  items: PLATFORM_NAV,
  appName: t('app.name'),
  orgName: t('platform.role'),
  context: t('platform.role'),
  banner: <StaleBanner />,
});

export function PlatformShell(props: PlatformShellProps): React.JSX.Element {
  const { user, title, toast, children } = props;
  return (
    <AppShell {...fixedProps()} userName={user.displayName ?? ''} title={title} toast={toast}>
      {children}
    </AppShell>
  );
}
