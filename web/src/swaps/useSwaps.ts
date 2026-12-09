// The swaps the member reads, live: their own in the current period, by the side they are on
// (from, to, takenBy), the period's open giveaways, and for admins the swaps waiting for their approval.
// Each list is a query the Rules can prove (rules-isolation: "the swaps as a member reads them").
import { parseSwap, parseSwapContacts, type SwapContacts, type SwapDoc } from '@shift-grid/rules';
import { where, type QueryConstraint } from 'firebase/firestore';
import { useMemo } from 'react';
import { useCollection, useDocument, type Item, type Loaded } from '../data/useFirestore.ts';
import { useOrg } from '../org/OrgContext.ts';

export type SwapLists = {
  /** Every swap of the period the member is a party to, newest first. */
  mine: Item<SwapDoc>[];
  /** Open giveaways of the period, the member's own included. */
  open: Item<SwapDoc>[];
  /** Admins only: swaps of the period waiting for an admin. */
  pending: Item<SwapDoc>[];
};

type List = Loaded<Item<SwapDoc>[]>;

const newestFirst = (a: Item<SwapDoc>, b: Item<SwapDoc>): number =>
  b.data.createdAt - a.data.createdAt;

const sorted = (items: Item<SwapDoc>[]): Item<SwapDoc>[] => [...items].sort(newestFirst);

function merged(lists: Item<SwapDoc>[][]): Item<SwapDoc>[] {
  const byId = new Map(lists.flat().map((item) => [item.id, item]));
  return sorted([...byId.values()]);
}

function filtersOf(memberId: string) {
  return {
    from: [where('from.memberId', '==', memberId)],
    to: [where('to.memberId', '==', memberId)],
    taken: [where('takenBy', '==', memberId)],
    open: [where('type', '==', 'giveaway'), where('status', '==', 'open')],
    pending: [where('status', '==', 'pendingAdmin')],
  };
}

/** One list of the period's swaps; `key` names it for the listener. */
function useSwapList(path: string | null, periodId: string, key: string, by: QueryConstraint[]) {
  return useCollection(
    path,
    parseSwap,
    [...by, where('periodId', '==', periodId)],
    `${key}-${periodId}`,
  );
}

export function useSwaps(periodId: string): Loaded<SwapLists> {
  const { orgId, membership } = useOrg();
  const path = `orgs/${orgId}/swaps`;
  const filters = filtersOf(membership.memberId);
  const from = useSwapList(path, periodId, 'from', filters.from);
  const to = useSwapList(path, periodId, 'to', filters.to);
  const taken = useSwapList(path, periodId, 'taken', filters.taken);
  const open = useSwapList(path, periodId, 'open', filters.open);
  const adminPath = membership.role === 'admin' ? path : null;
  const pending = useSwapList(adminPath, periodId, 'pending', filters.pending);
  // One object per set of snapshots, so a screen can tell when a swap action has reached it.
  return useMemo(() => combine(from, to, taken, open, pending), [from, to, taken, open, pending]);
}

function combine(from: List, to: List, taken: List, open: List, pending: List): Loaded<SwapLists> {
  // The admins' pending list counts too: a failure there must show, not leave approvals silently empty.
  const parts = [from, to, taken, open, pending];
  if (parts.some((part) => part.status === 'error')) return { status: 'error' };
  if (from.status !== 'ready' || to.status !== 'ready' || taken.status !== 'ready') {
    return { status: 'loading' };
  }
  if (open.status !== 'ready') return { status: 'loading' };
  const waiting = pending.status === 'ready' ? pending.data : [];
  const mine = merged([from.data, to.data, taken.data]);
  return { status: 'ready', data: { mine, open: sorted(open.data), pending: sorted(waiting) } };
}

/** The phones of one swap's two sides; readable by the parties and admins only. */
export function useSwapContacts(swapId: string): SwapContacts | null {
  const { orgId } = useOrg();
  const loaded = useDocument(`orgs/${orgId}/swaps/${swapId}/private/contacts`, parseSwapContacts);
  return loaded.status === 'ready' ? loaded.data : null;
}
