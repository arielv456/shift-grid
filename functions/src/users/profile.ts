// `users/{uid}`: created the first time someone signs in and kept in step with Google's name and
// picture. The client calls this once after sign-in; its own list of orgs then comes from
// `users/{uid}/memberships`, which only functions write. Entering an org sends its ID, so a member of
// several orgs comes back to the one they used last. Each call also records the UTC date, so the
// super-admin's usage screen can count active users.
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { parseMembership, parseUser, wallClock } from '@shift-grid/rules';
import { z } from 'zod';
import { withUser, type Answer, type Caller, type UserContext } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';

export type SyncProfileAnswer = Answer<{ isPlatformAdmin: boolean }>;

type Ref = DocumentReference;
type User = ReturnType<typeof parseUser>;
type Profile = Pick<User, 'displayName' | 'email' | 'photoURL'>;
/** One sign-in's update of the user document. */
type Syncing = {
  transaction: Transaction;
  ref: Ref;
  profile: Profile;
  today: string;
  lastOrgId: string | null;
};

export const syncProfile = withUser({
  input: z.object({
    lastOrgId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,128}$/)
      .optional(),
  }),
  rateLimit: GENERAL_LIMIT,
  handler: async (base, input): Promise<SyncProfileAnswer> => {
    const { db } = base.deps;
    const [, admin] = await Promise.all([
      db.runTransaction((transaction) => syncIn(transaction, base, input.lastOrgId)),
      db.doc(`platformAdmins/${base.caller.uid}`).get(),
    ]);
    return { ok: true, isPlatformAdmin: admin.exists };
  },
});

async function syncIn(
  transaction: Transaction,
  base: UserContext,
  wanted: string | undefined,
): Promise<void> {
  const { caller, deps } = base;
  const today = wallClock(deps.now(), 'UTC').date;
  const ref = deps.db.doc(`users/${caller.uid}`);
  const snap = await transaction.get(ref);
  const lastOrgId = await activeOrgId(transaction, ref, wanted);
  const syncing = { transaction, ref, profile: fromGoogle(caller), today, lastOrgId };
  if (snap.exists) updateIfChanged(syncing, parseUser(snap.data()));
  else createUser(syncing, deps.now());
}

const fromGoogle = (caller: Caller): Profile => ({
  displayName: caller.displayName ?? '',
  email: caller.verifiedEmail ?? '',
  photoURL: caller.photoURL,
});

/** Only an org the caller is an active member of is remembered; anything else is ignored. */
async function activeOrgId(
  transaction: Transaction,
  ref: Ref,
  wanted: string | undefined,
): Promise<string | null> {
  if (wanted === undefined) return null;
  const membership = await transaction.get(ref.collection('memberships').doc(wanted));
  const isActive = membership.exists && parseMembership(membership.data()).status === 'active';
  return isActive ? membership.id : null;
}

function createUser({ transaction, ref, profile, today, lastOrgId }: Syncing, now: number): void {
  transaction.create(ref, {
    v: 1,
    ...profile,
    createdAt: new Date(now),
    lastOrgId,
    lastActiveDate: today,
    theme: 'system',
    locale: 'he',
  });
}

function updateIfChanged(syncing: Syncing, user: User): void {
  if (isSame(user, syncing)) return;
  const { transaction, ref, profile, today, lastOrgId } = syncing;
  const remembered = lastOrgId === null ? {} : { lastOrgId };
  transaction.update(ref, { ...profile, lastActiveDate: today, ...remembered });
}

const isSame = (user: User, { profile, today, lastOrgId }: Syncing): boolean =>
  user.displayName === profile.displayName &&
  user.email === profile.email &&
  user.photoURL === profile.photoURL &&
  user.lastActiveDate === today &&
  (lastOrgId === null || user.lastOrgId === lastOrgId);
