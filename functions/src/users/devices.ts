// The devices a user's pushes go to: `users/{uid}/devices/{deviceId}`, holding the browser's
// Firebase Installation ID. The client registers after the user allows notifications and on each
// visit (so `lastSeenAt` stays fresh), and unregisters before signing out, so a shared browser stops getting
// the previous user's notifications. A device belongs to the caller only: the path is their uid.
// Unregistering can fail (offline, an expired session), so registering also takes the browser away from
// any other user who still has it: one browser installation reaches one person.
import type { CollectionReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { DEVICE_PLATFORMS } from '@shift-grid/rules';
import { z } from 'zod';
import { withUser, type Answer, type UserContext } from '../lib/callable.ts';
import { GENERAL_LIMIT } from '../lib/rate-limit.ts';

/** Phones, tablets and computers one person signs in on; the least recently seen makes room. */
export const MAX_DEVICES_PER_USER = 10;

/** A random ID the client keeps in its own storage: one per browser install. */
const deviceId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

const deviceInput = z.object({
  deviceId,
  installationId: z.string().regex(/^[A-Za-z0-9_:-]{8,256}$/),
  platform: z.enum(DEVICE_PLATFORMS),
});
type DeviceInput = z.infer<typeof deviceInput>;
type Registering = { devices: CollectionReference; input: DeviceInput; now: Date };

export const registerDevice = withUser({
  input: deviceInput,
  rateLimit: GENERAL_LIMIT,
  handler: (base, input) => register(base, input),
});

async function register({ caller, deps }: UserContext, input: DeviceInput): Promise<Answer> {
  const devices = deps.db.collection(`users/${caller.uid}/devices`);
  const registering = { devices, input, now: new Date(deps.now()) };
  await takeFromOthers(deps.db, caller.uid, input.installationId);
  await deps.db.runTransaction((transaction) => registerIn(transaction, registering));
  return { ok: true };
}

/** The same browser installation registered by someone else is theirs no longer. */
async function takeFromOthers(db: Firestore, uid: string, installationId: string): Promise<void> {
  const sameInstallation = await db
    .collectionGroup('devices')
    .where('installationId', '==', installationId)
    .limit(MAX_DEVICES_PER_USER)
    .get();
  const others = sameInstallation.docs.filter((doc) => doc.ref.parent.parent?.id !== uid);
  await Promise.all(others.map((doc) => doc.ref.delete()));
}

async function registerIn(transaction: Transaction, registering: Registering): Promise<void> {
  const { devices, input, now } = registering;
  const { installationId, platform } = input;
  const ref = devices.doc(input.deviceId);
  if ((await transaction.get(ref)).exists) {
    transaction.update(ref, { installationId, platform, lastSeenAt: now });
    return;
  }
  const beyondLimit = devices.orderBy('lastSeenAt', 'desc').offset(MAX_DEVICES_PER_USER - 1);
  const oldest = await transaction.get(beyondLimit);
  for (const extra of oldest.docs) transaction.delete(extra.ref);
  transaction.create(ref, { v: 1, installationId, platform, createdAt: now, lastSeenAt: now });
}

export const unregisterDevice = withUser({
  input: z.object({ deviceId }),
  rateLimit: GENERAL_LIMIT,
  handler: async ({ caller, deps }, input): Promise<Answer> => {
    await deps.db.doc(`users/${caller.uid}/devices/${input.deviceId}`).delete();
    return { ok: true };
  },
});
