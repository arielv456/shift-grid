// Reading a long query a page at a time (AGENTS.md: reads are bounded), for sweeps over many documents.
import type { Query, QueryDocumentSnapshot } from 'firebase-admin/firestore';

/** Visits the query's documents a page at a time, in order, until a page comes back short. */
export async function eachPage(
  query: Query,
  size: number,
  visit: (docs: QueryDocumentSnapshot[]) => Promise<void>,
): Promise<void> {
  let last: QueryDocumentSnapshot | undefined;
  for (;;) {
    const page = await (last ? query.startAfter(last) : query).limit(size).get();
    await visit(page.docs);
    if (page.size < size) return;
    last = page.docs.at(-1);
  }
}
