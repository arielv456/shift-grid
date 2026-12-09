// The overview's old addresses (`/admin/overview`, `/shift/:id`, `/print`) still open: links in
// notifications already sent keep working. They lead to the period's own page, gap or board: the one in
// `?period=`, else the period running now or next, else the periods list.
import { currentPeriod } from '@shift-grid/rules';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { useNow } from '../../data/useNow.ts';
import { usePeriods } from '../../data/usePeriods.ts';
import { t } from '../../i18n/index.ts';
import { useOrg } from '../../org/OrgContext.ts';
import { StatusScreen } from '../../org/OrgScreen.tsx';
import { PERIOD_PARAM } from './AdminPeriodLayout.tsx';

/** The part after the overview's address: the board, a shift's gap, or nothing. */
function useBelow(): string {
  const { '*': rest = '' } = useParams();
  if (rest === 'print') return '/print';
  return rest.startsWith('shift/') ? `/${rest}` : '';
}

export function OverviewRedirect(): React.JSX.Element {
  const { orgId, org } = useOrg();
  const below = useBelow();
  const asked = useSearchParams()[0].get(PERIOD_PARAM);
  const now = useNow();
  const periods = usePeriods(orgId, asked === null);
  const admin = `/o/${orgId}/admin`;
  if (asked !== null) return <Navigate to={`${admin}/periods/${asked}${below}`} replace />;
  if (periods.status !== 'ready') {
    return <StatusScreen title={t('state.loading')} status={periods.status} />;
  }
  const current = currentPeriod(periods.data, org.timezone, now);
  const to = current ? `${admin}/periods/${current.id}${below}` : `${admin}/periods`;
  return <Navigate to={to} replace />;
}
