// What the dispatcher's notices share: the org and instant they run at, and the record of what was already
// announced for a period, `periods/{p}/admin/notices`, never in a document clients listen to.
import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import { emptyNotices, parseNotices, type NoticesDoc, type Org } from '@shift-grid/rules';

/** A period holds at most a few hundred shifts. */
export const MAX_SHIFTS = 1000;

/** One org's notices at one instant; `now` comes from the caller, so tests own the clock. */
export type OrgAt = { db: Firestore; org: Org; now: number };

export const noticesOf = (periodRef: DocumentReference): DocumentReference =>
  periodRef.collection('admin').doc('notices');

export const readNotices = (org: Org, snap: DocumentSnapshot): NoticesDoc =>
  snap.exists ? parseNotices(snap.data()) : emptyNotices(org.orgId);

/** The periods' records, inside the transaction when one is given. */
export async function readAllNotices(
  { db, org }: OrgAt,
  refs: DocumentReference[],
  transaction?: Transaction,
): Promise<NoticesDoc[]> {
  const snaps = await (transaction ? transaction.getAll(...refs) : db.getAll(...refs));
  return snaps.map((snap) => readNotices(org, snap));
}
