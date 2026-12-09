// Each post's required qualifications, which the check reads on every shift of the post. Read for all
// of an org's posts (a whole period at once) or for the posts of a few shifts (a pick, a swap, a turn).
import type { DocumentReference, DocumentSnapshot, Firestore } from 'firebase-admin/firestore';
import { engineShift, parsePost, type Shift, type StoredShift } from '@shift-grid/rules';

/** Bound on the posts read at once (AGENTS.md); an org at the target scale is far below it. */
export const MAX_POSTS = 200;

/** Required qualification IDs by post ID. */
export type RequiredByPost = ReadonlyMap<string, string[]>;

/** Every post of the org. */
export async function allRequiredByPost(orgRef: DocumentReference): Promise<RequiredByPost> {
  const snap = await orgRef.collection('posts').limit(MAX_POSTS).get();
  return new Map(snap.docs.map((doc) => [doc.id, parsePost(doc.data()).requiredQualificationIds]));
}

/** The named posts only; an unknown post requires nothing. */
export async function requiredByPost(
  db: Firestore,
  orgId: string,
  postIds: string[],
): Promise<RequiredByPost> {
  const ids = [...new Set(postIds)];
  if (ids.length === 0) return new Map();
  const snaps = await db.getAll(...ids.map((postId) => db.doc(`orgs/${orgId}/posts/${postId}`)));
  const requiredOf = (snap: DocumentSnapshot): string[] =>
    snap.exists ? parsePost(snap.data()).requiredQualificationIds : [];
  return new Map(snaps.map((snap) => [snap.id, requiredOf(snap)]));
}

/** A stored shift as the check reads it, with what its post requires. */
export const postedShift = (
  id: string,
  shift: StoredShift & { postId: string },
  required: RequiredByPost,
): Shift => engineShift(id, shift, required.get(shift.postId) ?? []);
