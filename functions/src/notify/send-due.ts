// The dispatcher's sending step: due outbox entries across orgs, oldest first, one at a time.
// The daily email count is read once when the batch starts and incremented once at its end.
import {
  FieldValue,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { EMAIL_DAILY_QUOTA, parseEmailDaily } from '@shift-grid/rules';
import { errorKind } from '../lib/error-kind.ts';
import { deliverOne, type NotifyDeps } from './deliver.ts';

/** Entries per run: well inside the dispatcher's timeout; the rest wait five minutes for the next run. */
const MAX_PER_RUN = 100;
/**
 * Sending stops claiming new entries this long after the dispatcher run started (not after sending
 * started: the transitions and notices before it use the same 300 s timeout), so a run is never killed
 * between a send and the write that records it (which would send it again).
 */
export const RUN_BUDGET_MS = 200_000;

/** The day's email counter. The quota is the project's (Gmail's), so its day is the UTC day. */
export const emailCounterPath = (now: number): string =>
  `platform/counters/emailDaily/${new Date(now).toISOString().slice(0, 10)}`;

export type SendSummary = { entries: number; emailsSent: number };

/** `deadline` is a `performance.now()` value: the run's own start plus `RUN_BUDGET_MS`. */
export async function sendDue(
  db: Firestore,
  now: number,
  deps: NotifyDeps,
  deadline: number = performance.now() + RUN_BUDGET_MS,
): Promise<SendSummary> {
  const due = await dueEntries(db, now);
  if (due.empty) return { entries: 0, emailsSent: 0 };
  const emailsSent = await sendAll({ db, now, deps, deadline }, due.docs);
  return { entries: due.size, emailsSent };
}

/** The pending entries already due, across orgs, oldest first. */
const dueEntries = (db: Firestore, now: number): Promise<QuerySnapshot> =>
  db
    .collectionGroup('outbox')
    .where('status', '==', 'pending')
    .where('sendAt', '<=', new Date(now))
    .orderBy('sendAt')
    .limit(MAX_PER_RUN)
    .get();

/** One batch of due entries, sent until the run's deadline. */
type Batch = { db: Firestore; now: number; deps: NotifyDeps; deadline: number };

async function sendAll(batch: Batch, docs: QueryDocumentSnapshot[]): Promise<number> {
  const counterRef = batch.db.doc(emailCounterPath(batch.now));
  const counter = await counterRef.get();
  const sentBefore = counter.exists ? parseEmailDaily(counter.data()).sent : 0;
  let emailsSent = 0;
  for (const doc of docs) {
    if (performance.now() > batch.deadline) break;
    emailsSent += await sendOne(batch, doc.ref, sentBefore + emailsSent);
  }
  if (emailsSent > 0) await countEmails(counterRef, sentBefore, emailsSent);
  return emailsSent;
}

async function sendOne(batch: Batch, ref: DocumentReference, emailsToday: number): Promise<number> {
  try {
    return (await deliverOne(batch.db, ref, batch.now, batch.deps, emailsToday)).emailsSent;
  } catch (error) {
    // One broken entry must not hold back the rest; its lease expires and it is tried again.
    logger.error('outbox entry failed', { path: ref.path, kind: errorKind(error) });
    return 0;
  }
}

async function countEmails(
  counterRef: DocumentReference,
  sentBefore: number,
  sent: number,
): Promise<void> {
  await counterRef.set({ v: 1, sent: FieldValue.increment(sent) }, { merge: true });
  if (sentBefore < EMAIL_DAILY_QUOTA && sentBefore + sent >= EMAIL_DAILY_QUOTA) {
    // The log-based alert matches this line and tells the super-admin.
    logger.warn('daily email quota reached', { sent: sentBefore + sent });
  }
}
