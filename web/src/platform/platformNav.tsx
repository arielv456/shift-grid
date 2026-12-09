// The super-admin's own area: usage (the default) and organizations, plus the way back to the user's
// own orgs. The same items are the area's menu and, in an org's side menu, the super-admin group.
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Building2, ChartColumn, UserRound } from 'lucide-react';
import { call, type Answer } from '../api/call.ts';
import type { NavItem } from '../components/AppShell.tsx';
import { t } from '../i18n/index.ts';
import { SIZE } from '../theme/tokens.ts';
import type { LiveOrg } from './usageView.ts';

const icon = { size: SIZE.icon, 'aria-hidden': true } as const;

export const USAGE_PATH = '/platform';
export const ORGS_PATH = '/platform/orgs';

/** The two super-admin screens, for the super-admin group of an org side menu. */
export const PLATFORM_ITEMS: NavItem[] = [
  { to: USAGE_PATH, label: t('platform.usageNav'), icon: <ChartColumn {...icon} /> },
  { to: ORGS_PATH, label: t('platform.title'), icon: <Building2 {...icon} /> },
];

/** The super-admin area's own menu: its two screens and the user's own orgs. */
export const PLATFORM_NAV: NavItem[] = [
  ...PLATFORM_ITEMS,
  { to: '/orgs', label: t('platform.myOrgs'), icon: <UserRound {...icon} /> },
];

export const ORGS_KEY = ['platform', 'orgs'];
type ListAnswer = Answer<{ orgs: LiveOrg[] }>;

/** The live org list, shared by the usage and organizations screens (one query, one cache). */
export function useOrgList(): UseQueryResult<ListAnswer> {
  return useQuery({ queryKey: ORGS_KEY, queryFn: () => call<ListAnswer>('listOrgs', {}) });
}
