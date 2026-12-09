// Shared setup for the period tests: an org with a "Gate" post and a nightly shift type on
// every day, a second org for the "another org" cases, and helpers that call as its admin and read what
// was stored. Each test file seeds its own org under its own label and keeps to its own dates (the
// emulator and its dispatcher are shared). The bindings below are set by `usePeriodsOrg` before the
// file's tests run.
import {
  instantOf,
  parseAudit,
  parseOutbox,
  parsePeriod,
  parseShift,
  suggestedSettings,
  wallClock,
} from '@shift-grid/rules';
import { afterAll, beforeAll } from 'vitest';
import { createWorld, seedMember, seedOrg, type SeededOrg, type World } from './world.ts';

export const TZ = 'Asia/Jerusalem';
export const at = (date: string, time: string): number => instantOf(date, time, TZ);
export const DAY_MS = 86_400_000;

export let world: World;
export let org: SeededOrg;
export let other: SeededOrg;
export let nightTypeId: string;
export let postId: string;
export let nightCategoryId: string;
export let dayCategoryId: string;

export type AnyAnswer = { ok: boolean; code?: string } & Record<string, unknown>;
export const asAdmin = (name: Parameters<World['call']>[0], input: unknown): Promise<AnyAnswer> =>
  world.call(name, org.admin, { orgId: org.orgId, input });

export async function ok(name: Parameters<World['call']>[0], input: unknown): Promise<AnyAnswer> {
  const answer = await asAdmin(name, input);
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
}

export const periodRef = (periodId: string): FirebaseFirestore.DocumentReference =>
  world.db.doc(`orgs/${org.orgId}/periods/${periodId}`);
export const period = async (periodId: string): Promise<ReturnType<typeof parsePeriod>> =>
  parsePeriod((await periodRef(periodId).get()).data());

export async function outbox(template: string): Promise<ReturnType<typeof parseOutbox>[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/outbox`).get();
  return snap.docs.map((doc) => parseOutbox(doc.data())).filter((e) => e.template === template);
}

export async function audit(action: string): Promise<ReturnType<typeof parseAudit>[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/audit`).get();
  return snap.docs.map((doc) => parseAudit(doc.data())).filter((e) => e.action === action);
}

/** One open stage, from Wednesday 20:00 to Friday 12:00 of the week before the period starts. */
export const stagesBefore = (startDate: string): unknown[] => {
  const sunday = at(startDate, '12:00');
  const day = (offset: number): string => wallClock(sunday + offset * DAY_MS, TZ).date;
  return [
    {
      v: 1,
      id: 's1',
      method: 'open',
      startsAt: at(day(-4), '20:00'),
      endsAt: at(day(-2), '12:00'),
      params: { perMemberCap: null },
    },
  ];
};

/** Puts a member on a shift the way an admin's assignment does, with the member state. */
export async function assign(periodId: string, shiftId: string, memberId: string): Promise<string> {
  const shiftRef = periodRef(periodId).collection('shifts').doc(shiftId);
  const shift = parseShift((await shiftRef.get()).data());
  const assignmentId = `a-${shiftId}-${memberId}`;
  const stateRef = periodRef(periodId).collection('memberStates').doc(memberId);
  const state = await stateRef.get();
  const made = world.deps.now() + shift.assignments.length + (state.exists ? 1000 : 0);
  await shiftRef.update({
    assignments: [
      ...((await shiftRef.get()).get('assignments') as unknown[]),
      {
        id: assignmentId,
        memberId,
        displayName: 'Test Member',
        source: 'admin',
        stageId: null,
        round: null,
        at: new Date(made),
        by: 'seed',
      },
    ],
    assignedMemberIds: [...shift.assignedMemberIds, memberId],
  });
  await stateRef.set({
    v: 1,
    orgId: org.orgId,
    items: [
      ...(state.exists ? (state.get('items') as unknown[]) : []),
      {
        assignmentId,
        shiftId,
        startsAt: new Date(shift.startsAt),
        endsAt: new Date(shift.endsAt),
        date: shift.date,
        categoryIds: shift.categoryIds,
        stageId: null,
        round: null,
        source: 'admin',
      },
    ],
    complete: false,
    missing: [],
    updatedAt: new Date(made),
  });
  world.advance(5);
  return assignmentId;
}

/**
 * Completes the org settings the way the first publishing test in `periods.test.ts` does, so a period
 * this file publishes passes feasibility (the self-cancel rule must be set).
 */
export async function completeSettings(): Promise<void> {
  await ok('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
}

/** The ID of the nightly shift on `date`. */
export const nightShiftId = (date: string): string => `${nightTypeId}_${date}`;

/** Seeds the file's org and its catalogue before its tests, and closes the world after them. */
export function usePeriodsOrg(label: string): void {
  beforeAll(async () => {
    world = await createWorld();
    org = await seedOrg(world, label);
    other = await seedOrg(world, `${label}-other`);
    const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
    const byOrder = (order: number): string =>
      categories.docs.find((doc) => doc.get('order') === order)?.id ?? '';
    dayCategoryId = byOrder(0);
    nightCategoryId = byOrder(2);
    postId = String(
      (
        await ok('saveCatalogueItem', {
          type: 'posts',
          data: { name: 'Gate', requiredQualificationIds: [] },
        })
      ).id,
    );
    nightTypeId = String(
      (
        await ok('saveCatalogueItem', {
          type: 'shiftTypes',
          data: {
            name: 'Night',
            postId,
            startLocal: '22:00',
            endLocal: '06:00',
            timeCategoryId: nightCategoryId,
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            headcount: 2,
          },
        })
      ).id,
    );
  }, 60_000);
  afterAll(() => world.close());
}

/**
 * The period the "changes after publishing" tests edit: 7–13 Feb 2027, published with an open
 * stage the week before, and a member who holds the nights of `dates`.
 */
export async function publishedWithMember(
  dates: string[],
): Promise<{ periodId: string; memberId: string }> {
  await completeSettings();
  const periodId = String(
    (
      await ok('createPeriod', {
        name: 'Edited',
        startDate: '2027-02-07',
        endDate: '2027-02-13',
        copyStages: false,
      })
    ).periodId,
  );
  await ok('updatePeriod', { periodId, stages: stagesBefore('2027-02-07') });
  await ok('publishPeriod', { periodId });
  const { memberId } = await seedMember(world, org, 'worker');
  for (const date of dates) await assign(periodId, nightShiftId(date), memberId);
  return { periodId, memberId };
}
