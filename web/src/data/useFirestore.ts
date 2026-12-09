// Live Firestore reads (AGENTS.md): a listener per screen, closed on cleanup, bounded by a limit,
// every document read through its `parseX()`. The client only reads; writes go through callables.
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  type DocumentSnapshot,
  type FirestoreError,
  type QueryConstraint,
  type QuerySnapshot,
} from 'firebase/firestore';
import { useEffect, useState } from 'react';
import { db } from '../firebase.ts';

/**
 * `code` is Firestore's error code (`permission-denied`, `unavailable`, …) or `parse-failed` for a document
 * that does not match its schema; a disabled org shows up as a denied read.
 */
export type Loaded<T> =
  { status: 'loading' } | { status: 'error'; code?: string } | { status: 'ready'; data: T };
export type Item<T> = { id: string; data: T };

export const PARSE_FAILED = 'parse-failed';

/** The state of reads that are not all ready: failed when any failed, else still loading. */
export function pendingStatus(...reads: Loaded<unknown>[]): 'error' | 'loading' {
  return reads.some((read) => read.status === 'error') ? 'error' : 'loading';
}

/** Each part's data once all are ready; a null part (one with nothing to read) stays null. */
export type Ready<P> = {
  [K in keyof P]: P[K] extends Loaded<infer T>
    ? T
    : P[K] extends Loaded<infer T> | null
      ? T | null
      : never;
};

/** A screen's reads put together: their data once every one has arrived, else failed or still loading. */
export function readyParts<P extends Record<string, Loaded<unknown> | null>>(
  parts: P,
): Ready<P> | 'loading' | 'error' {
  const all = Object.values(parts).filter((part) => part !== null);
  if (all.some((part) => part.status === 'error')) return 'error';
  if (all.some((part) => part.status !== 'ready')) return 'loading';
  return Object.fromEntries(
    Object.entries(parts).map(([key, part]) => [key, part?.status === 'ready' ? part.data : null]),
  ) as Ready<P>;
}

/** Lists load up to 500 on the client. */
export const LIST_LIMIT = 500;

type Stored<T> = { key: string; value: Loaded<T> };
const LOADING = { status: 'loading' } as const;

/**
 * Keeps the latest value of one subscription. The value is stored with the key it belongs to, so a
 * screen that moves to another path shows "loading" at once instead of the previous path's data.
 */
function useSubscription<T>(
  key: string | null,
  subscribe: (onValue: (value: Loaded<T>) => void) => () => void,
): Loaded<T> {
  const [stored, setStored] = useState<Stored<T> | null>(null);
  useEffect(() => {
    if (key === null) return undefined;
    return subscribe((value) => {
      setStored({ key, value });
    });
    // The key names everything `subscribe` depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `subscribe` is rebuilt every render; the key is its identity
  }, [key]);
  return stored !== null && stored.key === key ? stored.value : LOADING;
}

/**
 * The observer of one listener: each snapshot is read into a value, a document that does not match its
 * schema becomes `parse-failed`, and a refused read keeps Firestore's code.
 */
function observer<Snap, T>(onValue: (value: Loaded<T>) => void, read: (snap: Snap) => T) {
  return {
    next: (snap: Snap) => {
      try {
        onValue({ status: 'ready', data: read(snap) });
      } catch {
        onValue({ status: 'error', code: PARSE_FAILED });
      }
    },
    error: (error: FirestoreError) => {
      onValue({ status: 'error', code: error.code });
    },
  };
}

/** One document; `data` is null when it does not exist. A null path waits (stays "loading"). */
export function useDocument<T>(path: string | null, parse: (data: unknown) => T): Loaded<T | null> {
  const read = (snap: DocumentSnapshot) => (snap.exists() ? parse(snap.data()) : null);
  return useSubscription<T | null>(path, (onValue) =>
    onSnapshot(doc(db, path ?? ''), observer(onValue, read)),
  );
}

/**
 * A collection, at most `LIST_LIMIT` documents. `filterKey` names the constraints, because two different
 * filters on one path are two different subscriptions.
 */
export function useCollection<T>(
  path: string | null,
  parse: (data: unknown) => T,
  constraints: QueryConstraint[] = [],
  filterKey = '',
): Loaded<Item<T>[]> {
  const key = path === null ? null : `${path}?${filterKey}`;
  const read = (snap: QuerySnapshot) =>
    snap.docs.map((item) => ({ id: item.id, data: parse(item.data()) }));
  // Built only when subscribing: a null path has no collection to name.
  const listed = () => query(collection(db, path ?? ''), ...constraints, limit(LIST_LIMIT));
  return useSubscription<Item<T>[]>(key, (onValue) =>
    onSnapshot(listed(), observer(onValue, read)),
  );
}
