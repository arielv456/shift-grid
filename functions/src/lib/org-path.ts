// For the dispatcher's sweeps across orgs (collection-group queries): the org comes from the document's
// path, so nothing is read or written in another org even if a document were misplaced.
import type { DocumentReference } from 'firebase-admin/firestore';
import { parseOrg, type Org } from '@shift-grid/rules';

/** The org a document of `orgs/{orgId}/{collection}/{id}` lives in, or null for a document elsewhere. */
export function orgRefOf(ref: DocumentReference): DocumentReference | null {
  const orgRef = ref.parent.parent;
  return orgRef?.parent.id === 'orgs' ? orgRef : null;
}

/** The org itself, or null when it is missing or its stored ID is not the one in its path. */
export async function orgAt(orgRef: DocumentReference): Promise<Org | null> {
  const snap = await orgRef.get();
  if (!snap.exists) return null;
  const org = parseOrg(snap.data());
  return org.orgId === orgRef.id ? org : null;
}
