// One subscription to the chosen period for its page, gap filling and the printable board (as
// for members): the layout route stays mounted while the admin opens a gap and comes back, so nothing is
// read again. On a period's own addresses the period is the `:periodId` in the path, and nothing else
// on reports it comes from `?period=`, and without it the current one. The toast lives here too,
// so "assigned" still shows after gap filling returns to the period's page.
import { invariant } from '@shift-grid/rules';
import { createContext, useContext } from 'react';
import { Outlet, useParams, useSearchParams } from 'react-router';
import { useToast } from '../../components/useToast.ts';
import type { Loaded } from '../../data/useFirestore.ts';
import { useNow } from '../../data/useNow.ts';
import { useAdminPeriod, type AdminPeriodData } from './useAdminPeriod.ts';

export const PERIOD_PARAM = 'period';

type Shared = {
  loaded: Loaded<AdminPeriodData | null>;
  toast: string | null;
  showToast: (text: string) => void;
};

const AdminPeriodContext = createContext<Shared | null>(null);

export function AdminPeriodLayout(): React.JSX.Element {
  const [params] = useSearchParams();
  // A layout route sees the params of the route below it.
  const { periodId } = useParams();
  const loaded = useAdminPeriod(
    periodId ?? params.get(PERIOD_PARAM),
    useNow(),
    periodId !== undefined,
  );
  const [toast, showToast] = useToast();
  return (
    <AdminPeriodContext value={{ loaded, toast, showToast }}>
      <Outlet />
    </AdminPeriodContext>
  );
}

/** The period data and the toast of the enclosing `AdminPeriodLayout`. */
export function useSharedAdminPeriod(): Shared {
  const shared = useContext(AdminPeriodContext);
  invariant(shared !== null, 'useSharedAdminPeriod needs AdminPeriodLayout above it');
  return shared;
}
