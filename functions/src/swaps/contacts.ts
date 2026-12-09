// A phone copied into a swap's contacts leaves with its member. When a member is
// removed, their side of every swap they were on, ended ones included, is cleared; the other side's
// phone stays for the member who is still there.
import { FieldPath, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { PARTY_FIELDS } from './parties.ts';

/** Swaps read per page; one batch writes at most this many contacts. */
const PAGE = 200;

type Side = 'from' | 'to';

/** One member's phone being cleared; `cleared` holds the swaps already done. */
type Forgetting = { db: Firestore; orgId: string; memberId: string; cleared: Set<string> };

/** The side of the contacts a member's phone sits on in this swap, if they are a party. */
function sideOf(doc: QueryDocumentSnapshot, memberId: string): Side | null {
  const data = doc.data();
  const from = data.from as { memberId?: unknown } | undefined;
  const to = data.to as { memberId?: unknown } | null | undefined;
  if (from?.memberId === memberId) return 'from';
  if (to?.memberId === memberId || data.takenBy === memberId) return 'to';
  return null;
}

/** Clears one member's phone from the contacts of every swap they were on; returns how many changed. */
export async function forgetMemberPhone(
  db: Firestore,
  orgId: string,
  memberId: string,
): Promise<number> {
  const forgetting: Forgetting = { db, orgId, memberId, cleared: new Set() };
  for (const field of PARTY_FIELDS) await forgetOn(forgetting, field);
  return forgetting.cleared.size;
}

/** Every swap whose `field` names the member, page by page. */
async function forgetOn(forgetting: Forgetting, field: string): Promise<void> {
  const { db, orgId, memberId } = forgetting;
  const query = db
    .collection(`orgs/${orgId}/swaps`)
    .where(field, '==', memberId)
    .orderBy(FieldPath.documentId())
    .limit(PAGE);
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const page = await (last ? query.startAfter(last) : query).get();
    await forgetPage(forgetting, page.docs);
    if (page.docs.length < PAGE) return;
    last = page.docs.at(-1);
  }
}

async function forgetPage(forgetting: Forgetting, docs: QueryDocumentSnapshot[]): Promise<void> {
  const batch = forgetting.db.batch();
  for (const doc of docs) {
    const side = sideOf(doc, forgetting.memberId);
    if (side === null || forgetting.cleared.has(doc.id)) continue;
    forgetting.cleared.add(doc.id);
    batch.update(doc.ref.collection('private').doc('contacts'), { [side]: null });
  }
  await batch.commit();
}
