// Firestore gives a transaction up under contention, after its own retries, with one of two gRPC
// codes. Every transaction that changes assignments answers `BUSY` then, and the client repeats the call
// with the same request ID.
import type { DocumentReference, DocumentSnapshot, Transaction } from 'firebase-admin/firestore';
import {
  earlierAnswer,
  finish,
  type Answer,
  type Failure,
  type MemberContext,
  type Refusal,
} from './callable.ts';

const GRPC_DEADLINE_EXCEEDED = 4;
const GRPC_ABORTED = 10;

/** True when Firestore gave the transaction up under contention (a lock timeout or a deadline). */
export function isContentionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === GRPC_ABORTED || code === GRPC_DEADLINE_EXCEEDED;
}

/**
 * Runs a transaction's work and answers like a pick when it fails: the answer already recorded
 * under the request ID when the same request raced itself, `BUSY` under contention; anything else throws.
 */
export async function guarded<A extends Answer>(
  context: MemberContext,
  work: () => Promise<A>,
): Promise<A | Failure<'BUSY' | Refusal>> {
  try {
    return await work();
  } catch (error) {
    const answer = earlierAnswer<A>(await context.requestRef.get(), context.caller.uid);
    if (answer) return answer;
    if (isContentionError(error)) return { ok: false, code: 'BUSY' };
    throw error;
  }
}

export type Snaps = (DocumentSnapshot | undefined)[];

/** A transaction's work on the documents read with the request record; it may read more before writing. */
export type RecordedWork<A> = (transaction: Transaction, snaps: Snaps) => A | Promise<A>;

/**
 * The transaction of a callable that changes assignments: it reads the request record with the
 * given documents, returns the earlier answer when the same request already ran, and otherwise records
 * the answer the work gives. Contention, and a request that raced itself, answer like a pick (`guarded`).
 */
export function guardedTransaction<A extends Answer>(
  context: MemberContext,
  refs: DocumentReference[],
  work: RecordedWork<A>,
): Promise<A | Failure<'BUSY' | Refusal>> {
  return guarded(context, () => recordedTransaction(context, refs, work));
}

/** The same transaction without the contention answers, for a caller that guards more than it. */
export function recordedTransaction<A extends Answer>(
  context: MemberContext,
  refs: DocumentReference[],
  work: RecordedWork<A>,
): Promise<A | Failure<Refusal>> {
  return context.deps.db.runTransaction((transaction) =>
    recordedRun(transaction, context, refs, work),
  );
}

async function recordedRun<A extends Answer>(
  transaction: Transaction,
  context: MemberContext,
  refs: DocumentReference[],
  work: RecordedWork<A>,
): Promise<A | Failure<Refusal>> {
  const [requestSnap, ...snaps] = await transaction.getAll(context.requestRef, ...refs);
  const earlier = earlierAnswer<A>(requestSnap, context.caller.uid);
  return earlier ?? finish(transaction, context, await work(transaction, snaps));
}
