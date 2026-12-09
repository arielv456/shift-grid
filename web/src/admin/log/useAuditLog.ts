// The audit log, 50 entries a page, newest first, filtered by period, member and action. The log is
// history and never changes, so it is read page by page with a cursor rather than listened to.
import { parseAudit, type AuditEntry } from '@shift-grid/rules';
import {
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../../firebase.ts';

/** 50 entries a page. */
export const AUDIT_PAGE = 50;

export type AuditFilter = {
  periodId: string | null;
  memberId: string | null;
  action: AuditEntry['action'] | null;
};

type Page = { entries: { id: string; data: AuditEntry }[]; cursor: QueryDocumentSnapshot | null };

type Cursor = QueryDocumentSnapshot | null;

const filterConstraints = (filter: AuditFilter): QueryConstraint[] => [
  ...(filter.periodId === null ? [] : [where('periodId', '==', filter.periodId)]),
  ...(filter.memberId === null ? [] : [where('memberIds', 'array-contains', filter.memberId)]),
  ...(filter.action === null ? [] : [where('action', '==', filter.action)]),
];

async function readPage(orgId: string, filter: AuditFilter, after: Cursor): Promise<Page> {
  const constraints = [
    ...filterConstraints(filter),
    orderBy('at', 'desc'),
    ...(after === null ? [] : [startAfter(after)]),
    limit(AUDIT_PAGE),
  ];
  const snap = await getDocs(query(collection(db, `orgs/${orgId}/audit`), ...constraints));
  return {
    entries: snap.docs.map((doc) => ({ id: doc.id, data: parseAudit(doc.data()) })),
    cursor: snap.docs.length === AUDIT_PAGE ? (snap.docs.at(-1) ?? null) : null,
  };
}

export function useAuditLog(
  orgId: string,
  filter: AuditFilter,
): UseInfiniteQueryResult<InfiniteData<Page>> {
  return useInfiniteQuery({
    queryKey: ['audit', orgId, filter.periodId, filter.memberId, filter.action],
    queryFn: ({ pageParam }) => readPage(orgId, filter, pageParam),
    initialPageParam: null as QueryDocumentSnapshot | null,
    getNextPageParam: (last) => last.cursor,
  });
}
