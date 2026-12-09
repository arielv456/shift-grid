import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, it } from 'vitest';
import { joinInTransaction } from './redeem.ts';

/** An error with a gRPC code, as the Firestore SDK rejects with. */
const grpcError = (code: number): Error =>
  Object.assign(new Error(`gRPC ${String(code)}`), { code });

/** A database whose transactions always fail with `error`. */
const failingDb = (error: Error): Firestore =>
  ({ runTransaction: () => Promise.reject(error) }) as unknown as Firestore;

describe('joining through a shared link under contention', () => {
  const update = () =>
    Promise.resolve({ ok: true as const, orgId: 'org', status: 'pending' as const });

  it('answers BUSY when Firestore gives the transaction up (ABORTED or DEADLINE_EXCEEDED)', async () => {
    for (const code of [10, 4]) {
      await expect(joinInTransaction(failingDb(grpcError(code)), update)).resolves.toEqual({
        ok: false,
        code: 'BUSY',
      });
    }
  });

  it('lets any other failure through', async () => {
    const other = grpcError(7);
    await expect(joinInTransaction(failingDb(other), update)).rejects.toBe(other);
  });
});
