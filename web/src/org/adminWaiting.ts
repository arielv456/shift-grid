// What waits for an admin: join requests and swaps waiting for an admin's answer. Read once
// in the org area, which stays mounted, so the badge on the admin tab and the dashboard's list share the same
// two listeners instead of opening them again on every screen. Members never open them: the Rules refuse
// these lists to anyone but an admin.
import { parseMember, parseSwap, type MemberDoc, type SwapDoc } from '@shift-grid/rules';
import { where } from 'firebase/firestore';
import { createContext, useContext } from 'react';
import { pendingStatus, useCollection, type Item, type Loaded } from '../data/useFirestore.ts';

export type AdminWaiting = {
  /** Members asking to join, oldest first. */
  joins: Item<MemberDoc>[];
  /** Swaps waiting for an admin, oldest first. */
  swaps: Item<SwapDoc>[];
  count: number;
};

/** The admin's waiting list; null for a member, who has none. */
export const AdminWaitingContext = createContext<Loaded<AdminWaiting> | null>(null);

/** The documents of a collection in one status; a null path waits. */
const useWithStatus = <T>(path: string | null, parse: (data: unknown) => T, status: string) =>
  useCollection(path, parse, [where('status', '==', status)], status);

/** Opens the two listeners for an admin of `orgId`; nothing for null. */
export function useAdminWaitingQuery(orgId: string | null): Loaded<AdminWaiting> | null {
  const joins = useWithStatus(orgId && `orgs/${orgId}/members`, parseMember, 'pending');
  const swaps = useWithStatus(orgId && `orgs/${orgId}/swaps`, parseSwap, 'pendingAdmin');
  if (orgId === null) return null;
  if (joins.status !== 'ready' || swaps.status !== 'ready') {
    return { status: pendingStatus(joins, swaps) };
  }
  const byJoined = [...joins.data].sort((a, b) => a.data.joinedAt - b.data.joinedAt);
  const byCreated = [...swaps.data].sort((a, b) => a.data.createdAt - b.data.createdAt);
  return {
    status: 'ready',
    data: { joins: byJoined, swaps: byCreated, count: byJoined.length + byCreated.length },
  };
}

export function useAdminWaiting(): Loaded<AdminWaiting> | null {
  return useContext(AdminWaitingContext);
}

/** The count for the badge: 0 until it is known, and for a member. */
export function waitingCount(waiting: Loaded<AdminWaiting> | null): number {
  return waiting?.status === 'ready' ? waiting.data.count : 0;
}
