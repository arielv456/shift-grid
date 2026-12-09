// Concurrent picks on the emulator: the required concurrency tests. Runs with `npm run test:emulator`.
import { randomUUID } from 'node:crypto';
import { initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runPick, type PickResult } from '../../src/spike/pick-transaction.ts';

const NOW = Date.UTC(2026, 11, 3, 12);
const HOUR = 3_600_000;
let app: App;
let db: Firestore;

beforeAll(() => {
  app = initializeApp({ projectId: 'demo-shift-grid' }, `spike-${randomUUID()}`);
  db = getFirestore(app);
});

afterAll(async () => {
  await db.terminate();
});

async function seedShift(
  orgId: string,
  shiftId: string,
  startsAt: number,
  headcount = 1,
): Promise<void> {
  await db.doc(`orgs/${orgId}/periods/p1/shifts/${shiftId}`).set({
    v: 1,
    startsAt,
    endsAt: startsAt + 8 * HOUR,
    headcount,
    assignments: [],
    assignedMemberIds: [],
  });
}

// The client repeats a `BUSY` call up to 3 times, with a short growing pause.
const BUSY_RETRY_PAUSES_MS = [100, 300, 900];

/** Picks the way a client does: a `BUSY` answer is retried with the same request ID. */
async function pick(
  orgId: string,
  shiftId: string,
  memberId: string,
  requestId = randomUUID(),
): Promise<PickResult> {
  const input = { orgId, periodId: 'p1', shiftId, memberId, requestId };
  let result = await runPick(db, input, NOW, randomUUID);
  for (const pause of BUSY_RETRY_PAUSES_MS) {
    if (result.ok || result.code !== 'BUSY') break;
    await new Promise((resolve) => setTimeout(resolve, pause));
    result = await runPick(db, input, NOW, randomUUID);
  }
  return result;
}

describe('concurrent picks (emulator)', () => {
  it('lets exactly one of 50 simultaneous members take a one-place shift; 49 get FULL', async () => {
    const orgId = `org-${randomUUID()}`;
    await seedShift(orgId, 's1', NOW + 24 * HOUR);
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) => pick(orgId, 's1', `m-${String(i)}`)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === 'FULL')).toHaveLength(49);
    const shift = (await db.doc(`orgs/${orgId}/periods/p1/shifts/s1`).get()).data();
    expect(shift?.assignments).toHaveLength(1);
  });

  it('lets one member take only one of two overlapping shifts sent at once', async () => {
    const orgId = `org-${randomUUID()}`;
    await seedShift(orgId, 'a', NOW + 24 * HOUR, 5);
    await seedShift(orgId, 'b', NOW + 28 * HOUR, 5);
    const results = await Promise.all([pick(orgId, 'a', 'm-1'), pick(orgId, 'b', 'm-1')]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === 'OVERLAP')).toHaveLength(1);
    const state = (await db.doc(`orgs/${orgId}/periods/p1/memberStates/m-1`).get()).data();
    expect(state?.items).toHaveLength(1);
  });

  it('returns the first result for a repeated request ID (idempotent)', async () => {
    const orgId = `org-${randomUUID()}`;
    await seedShift(orgId, 's1', NOW + 24 * HOUR, 2);
    const requestId = randomUUID();
    const first = await pick(orgId, 's1', 'm-1', requestId);
    const again = await pick(orgId, 's1', 'm-1', requestId);
    expect(again).toEqual(first);
    const shift = (await db.doc(`orgs/${orgId}/periods/p1/shifts/s1`).get()).data();
    expect(shift?.assignments).toHaveLength(1);
  });

  it('never writes the period document', async () => {
    const orgId = `org-${randomUUID()}`;
    await seedShift(orgId, 's1', NOW + 24 * HOUR);
    await pick(orgId, 's1', 'm-1');
    expect((await db.doc(`orgs/${orgId}/periods/p1`).get()).exists).toBe(false);
  });

  it('keeps every field of the earlier assignments when another member picks the same shift', async () => {
    const orgId = `org-${randomUUID()}`;
    await seedShift(orgId, 's1', NOW + 24 * HOUR, 3);
    const shiftRef = db.doc(`orgs/${orgId}/periods/p1/shifts/s1`);
    const existing = { id: 'a-0', memberId: 'm-0', source: 'admin', at: NOW - HOUR };
    await shiftRef.update({ assignments: [existing], assignedMemberIds: ['m-0'] });
    await pick(orgId, 's1', 'm-1');
    await pick(orgId, 's1', 'm-2');
    const assignments = (await shiftRef.get()).data()?.assignments as Record<string, unknown>[];
    expect(assignments).toHaveLength(3);
    expect(assignments[0]).toEqual(existing);
    expect(assignments[1]).toMatchObject({ memberId: 'm-1', at: NOW });
  });

  it('fills a three-place shift with exactly three of 50 simultaneous members', async () => {
    const orgId = `org-${randomUUID()}`;
    await seedShift(orgId, 's1', NOW + 24 * HOUR, 3);
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) => pick(orgId, 's1', `m-${String(i)}`)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    const states = await db.collection(`orgs/${orgId}/periods/p1/memberStates`).get();
    expect(states.size).toBe(3);
  });

  it('answers NOT_FOUND for a shift that does not exist', async () => {
    expect(await pick(`org-${randomUUID()}`, 'missing', 'm-1')).toEqual({
      ok: false,
      code: 'NOT_FOUND',
    });
  });
});
