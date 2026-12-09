import { describe, expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { checkMinimal, runPick } from './pick-transaction.ts';

const shift = {
  v: 1 as const,
  startsAt: 100,
  endsAt: 200,
  headcount: 1,
  assignments: [],
  assignedMemberIds: [],
};

describe('checkMinimal (prototype rules)', () => {
  it('allows a free shift with no overlap', () => {
    expect(checkMinimal(shift, 'm1', [])).toBeNull();
  });

  it('returns FULL when the shift has no free place', () => {
    const full = {
      ...shift,
      assignments: [{ id: 'a', memberId: 'm2' }],
      assignedMemberIds: ['m2'],
    };
    expect(checkMinimal(full, 'm1', [])).toBe('FULL');
  });

  it('returns ALREADY_ASSIGNED before FULL for a member already on the shift', () => {
    const taken = {
      ...shift,
      assignments: [{ id: 'a', memberId: 'm1' }],
      assignedMemberIds: ['m1'],
    };
    expect(checkMinimal(taken, 'm1', [])).toBe('ALREADY_ASSIGNED');
  });

  it('returns OVERLAP when the member has an overlapping shift, but not for touching ones', () => {
    expect(
      checkMinimal(shift, 'm1', [{ assignmentId: 'x', shiftId: 'o', startsAt: 150, endsAt: 250 }]),
    ).toBe('OVERLAP');
    expect(
      checkMinimal(shift, 'm1', [{ assignmentId: 'x', shiftId: 'o', startsAt: 200, endsAt: 300 }]),
    ).toBeNull();
  });
});

describe('runPick under contention', () => {
  const input = { orgId: 'o', periodId: 'p', shiftId: 's', memberId: 'm', requestId: 'request-1' };
  const ref: { collection: () => typeof ref; doc: () => typeof ref } = {
    collection: () => ref,
    doc: () => ref,
  };
  const dbThatFailsWith = (error: Error): Firestore =>
    ({ ...ref, runTransaction: () => Promise.reject(error) }) as unknown as Firestore;
  const grpcError = (code: number): Error => Object.assign(new Error('grpc'), { code });

  it.each([
    { name: 'a lock timeout (ABORTED)', code: 10 },
    { name: 'a deadline (DEADLINE_EXCEEDED)', code: 4 },
  ])('answers BUSY when Firestore gives up the transaction on $name', async ({ code }) => {
    const result = await runPick(dbThatFailsWith(grpcError(code)), input, 0, () => 'a-1');
    expect(result).toEqual({ ok: false, code: 'BUSY' });
  });

  it('lets any other failure surface instead of hiding it', async () => {
    const permissionDenied = 7;
    await expect(
      runPick(dbThatFailsWith(grpcError(permissionDenied)), input, 0, () => 'a-1'),
    ).rejects.toThrow('grpc');
  });
});
