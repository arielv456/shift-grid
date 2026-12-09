// The org's periods, newest first: one query, key and order for the periods list, the period
// layout, the dashboard and every period filter, so moving between them reads the cache and one index
// serves them all.
import { parsePeriod, type Period } from '@shift-grid/rules';
import { orderBy } from 'firebase/firestore';
import { useCollection, type Item, type Loaded } from './useFirestore.ts';

/** `isWanted`: false while the screen does not need the list yet (nothing is read). */
export function usePeriods(orgId: string, isWanted = true): Loaded<Item<Period>[]> {
  return useCollection(
    isWanted ? `orgs/${orgId}/periods` : null,
    parsePeriod,
    [orderBy('startDate', 'desc')],
    'newest',
  );
}
