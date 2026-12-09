// Per-user rate limits, stored in `users/{uid}/rateLimits/{bucket}` (readable by nobody).
// A fixed window: simple, one small document per bucket, and good enough to stop a runaway client.
import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { z } from 'zod';

export type RateLimit = { bucket: string; max: number; windowMs: number };

const MINUTE = 60_000;
/** 30 calls a minute for picking and cancelling. */
export const PICK_LIMIT: RateLimit = { bucket: 'pick', max: 30, windowMs: MINUTE };
/** 5 a minute for creating invites. */
export const INVITE_LIMIT: RateLimit = { bucket: 'invite', max: 5, windowMs: MINUTE };
/** A test notification to one's own device; each one holds an instance for a few seconds. */
export const TEST_PUSH_LIMIT: RateLimit = { bucket: 'testPush', max: 3, windowMs: 10 * MINUTE };
/** Connecting an org's Gmail account; repeated bad logins can get the account locked by Google. */
export const MAIL_CONNECT_LIMIT: RateLimit = {
  bucket: 'mailConnect',
  max: 5,
  windowMs: 60 * MINUTE,
};
/** Everything else an admin or a member does by hand. */
export const GENERAL_LIMIT: RateLimit = { bucket: 'general', max: 60, windowMs: MINUTE };
/** 3 join requests per user per org per day. */
export const joinLimit = (orgId: string): RateLimit => ({
  bucket: `join-${orgId}`,
  max: 3,
  windowMs: 24 * 60 * MINUTE,
});

const stored = z.object({ v: z.literal(1), windowStart: z.number(), count: z.number() });

/** Counts one call. False when the caller has used the bucket up for the current window. */
export async function takeFromRateLimit(
  db: Firestore,
  uid: string,
  limit: RateLimit,
  now: number,
): Promise<boolean> {
  const ref = db.doc(`users/${uid}/rateLimits/${limit.bucket}`);
  return db.runTransaction((transaction) => countCall(transaction, ref, limit, now));
}

async function countCall(
  transaction: Transaction,
  ref: DocumentReference,
  limit: RateLimit,
  now: number,
): Promise<boolean> {
  const snap = await transaction.get(ref);
  const current = snap.exists ? stored.parse(snap.data()) : null;
  const isSameWindow = current !== null && now - current.windowStart < limit.windowMs;
  if (isSameWindow && current.count >= limit.max) return false;
  const windowStart = isSameWindow ? current.windowStart : now;
  transaction.set(ref, { v: 1, windowStart, count: isSameWindow ? current.count + 1 : 1 });
  return true;
}
