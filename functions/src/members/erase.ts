// What leaving and full deletion do beyond the member's own documents: the member's preferences go
// (leaving), and a full deletion replaces the name in every assignment of the org, past periods included.
// A new name reaches the assignments of periods not yet closed.
import type {
  DocumentReference,
  Firestore,
  QueryDocumentSnapshot,
  QuerySnapshot,
  Transaction,
} from 'firebase-admin/firestore';
import { parseShift } from '@shift-grid/rules';
import { logger } from 'firebase-functions';
import { errorKind } from '../lib/error-kind.ts';
import { eachPage } from '../lib/paging.ts';

/** Shifts handled per page; the query keeps going until a page comes back short. */
const SHIFT_PAGE = 200;
/** Periods whose shifts and preferences can still matter: every status but archived. */
export const OPEN_STATUSES = ['draft', 'scheduled', 'active', 'closed'];
const MAX_OPEN_PERIODS = 20;
/** Periods a name change reaches; closed periods stay as they were. */
const NOT_CLOSED_STATUSES = ['draft', 'scheduled', 'active'];
/** A member's shifts in one period are far fewer; this bounds the read. */
const MAX_SHIFTS_PER_PERIOD = 500;

/** The org's periods in the given statuses, at most a few. */
export const periodsIn = (
  db: Firestore,
  orgId: string,
  statuses: string[],
): Promise<QuerySnapshot> =>
  db
    .collection(`orgs/${orgId}/periods`)
    .where('status', 'in', statuses)
    .limit(MAX_OPEN_PERIODS)
    .get();

/** One member's new name, counted per shift that changed. */
type Renaming = { db: Firestore; memberId: string; name: string; changed: number };

/**
 * Writes the name into the member's assignments of one shift, in a short transaction so a pick on the
 * same shift meanwhile is never lost.
 */
async function renameInShift(renaming: Renaming, ref: DocumentReference): Promise<void> {
  if (await renaming.db.runTransaction((transaction) => renameIn(transaction, renaming, ref))) {
    renaming.changed += 1;
  }
}

async function renameIn(transaction: Transaction, renaming: Renaming, ref: DocumentReference) {
  const { memberId, name } = renaming;
  const snap = await transaction.get(ref);
  if (!snap.exists) return false;
  const own = parseShift(snap.data()).assignments.filter((item) => item.memberId === memberId);
  if (own.length === 0 || own.every((item) => item.displayName === name)) return false;
  // The stored entries are written back as they are, so `at` stays a Timestamp.
  const raw = snap.get('assignments') as { memberId: string }[];
  const renamed = raw.map((item) =>
    item.memberId === memberId ? { ...item, displayName: name } : item,
  );
  transaction.update(ref, { assignments: renamed });
  return true;
}

async function renameAll(renaming: Renaming, refs: DocumentReference[]): Promise<void> {
  for (const ref of refs) await renameInShift(renaming, ref);
}

/**
 * Full deletion: `displayName` becomes `name` in every assignment of the member in the org, one shift
 * at a time. Returns the shifts changed.
 */
export async function replaceAssignmentNames(
  db: Firestore,
  orgId: string,
  memberId: string,
  name: string,
): Promise<number> {
  const renaming = { db, memberId, name, changed: 0 };
  const query = db
    .collectionGroup('shifts')
    .where('orgId', '==', orgId)
    .where('assignedMemberIds', 'array-contains', memberId)
    .orderBy('startsAt');
  await eachPage(query, SHIFT_PAGE, (docs) => renameAll(renaming, refsInOrg(docs, orgId)));
  return renaming.changed;
}

/** The path must agree with the stored org. */
const refsInOrg = (docs: QueryDocumentSnapshot[], orgId: string): DocumentReference[] =>
  docs.filter((doc) => doc.ref.parent.parent?.parent.parent?.id === orgId).map((doc) => doc.ref);

/**
 * the member's new name in every assignment of the periods not yet closed. The name change is
 * already saved when this runs, so a failure is logged with IDs for the log-based alert and the
 * caller still answers ok; the next name change or the board's own name read covers it.
 */
export async function renameInOpenPeriods(
  db: Firestore,
  orgId: string,
  memberId: string,
  name: string,
): Promise<number> {
  const renaming = { db, memberId, name, changed: 0 };
  try {
    await renameOpen(renaming, orgId);
  } catch (error) {
    const ids = { orgId, memberId };
    logger.error('renaming a member in open periods failed', { ...ids, error: errorKind(error) });
  }
  return renaming.changed;
}

async function renameOpen(renaming: Renaming, orgId: string): Promise<void> {
  const periods = await periodsIn(renaming.db, orgId, NOT_CLOSED_STATUSES);
  for (const period of periods.docs) {
    const shifts = await period.ref
      .collection('shifts')
      .where('assignedMemberIds', 'array-contains', renaming.memberId)
      .limit(MAX_SHIFTS_PER_PERIOD)
      .get();
    await renameAll(
      renaming,
      shifts.docs.map((doc) => doc.ref),
    );
  }
}

/** Leaving: the member's preferences in every period that is not archived are deleted. */
export async function deleteMemberPreferences(
  db: Firestore,
  orgId: string,
  memberId: string,
): Promise<void> {
  const periods = await periodsIn(db, orgId, OPEN_STATUSES);
  const writer = db.batch();
  for (const period of periods.docs) {
    writer.delete(period.ref.collection('preferences').doc(memberId));
  }
  await writer.commit();
}
