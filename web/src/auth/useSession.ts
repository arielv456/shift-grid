// What the app knows about the signed-in user beyond Firebase Auth: their orgs, straight from
// `users/{uid}/memberships` (only functions write it), and whether they are the super-admin.
import { parseMembership, parseUser, type Membership } from '@shift-grid/rules';
import { useQuery } from '@tanstack/react-query';
import { call, type Answer } from '../api/call.ts';
import {
  pendingStatus,
  useCollection,
  useDocument,
  type Item,
  type Loaded,
} from '../data/useFirestore.ts';

type Profile = Answer<{ isPlatformAdmin: boolean }>;

/**
 * Creates or refreshes `users/{uid}` once per session and per org entered; entering an org records it
 * as the last one used.
 */
export function useProfile(uid: string, lastOrgId?: string): Loaded<{ isPlatformAdmin: boolean }> {
  const profile = useQuery({
    queryKey: ['profile', uid, lastOrgId ?? null],
    queryFn: () => call<Profile>('syncProfile', lastOrgId === undefined ? {} : { lastOrgId }),
    staleTime: Infinity,
    retry: false,
  });
  if (profile.isPending) return { status: 'loading' };
  if (!profile.data?.ok) return { status: 'error' };
  return { status: 'ready', data: { isPlatformAdmin: profile.data.isPlatformAdmin } };
}

export type Session = {
  active: Item<Membership>[];
  pending: Item<Membership>[];
  lastOrgId: string | null;
  isPlatformAdmin: boolean;
};

export function useSession(uid: string): Loaded<Session> {
  const memberships = useCollection(`users/${uid}/memberships`, parseMembership);
  const profile = useProfile(uid);
  // The profile call creates the document on a first sign-in, so it is read only after the call.
  const userDoc = useDocument(profile.status === 'ready' ? `users/${uid}` : null, parseUser);

  if (memberships.status !== 'ready' || profile.status !== 'ready' || userDoc.status !== 'ready') {
    return { status: pendingStatus(memberships, profile, userDoc) };
  }
  const { isPlatformAdmin } = profile.data;
  const lastOrgId = userDoc.data?.lastOrgId ?? null;
  return { status: 'ready', data: { ...byStatus(memberships.data), lastOrgId, isPlatformAdmin } };
}

const byStatus = (memberships: Item<Membership>[]) => ({
  active: memberships.filter((item) => item.data.status === 'active'),
  pending: memberships.filter((item) => item.data.status === 'pending'),
});
