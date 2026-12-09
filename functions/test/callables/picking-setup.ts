// Shared setup for the picking tests: an org with a nightly shift of one place, a published
// week in January 2030 whose open stage is running, three members and a second org. Each test file seeds
// its own org under its own label (the emulator is shared). The bindings below are set by
// `usePickingOrg` before the file's tests run.
import { instantOf, parseAudit, parseOrg, suggestedSettings } from '@shift-grid/rules';
import { afterAll, beforeAll } from 'vitest';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

export const TZ = 'Asia/Jerusalem';
export const at = (date: string, time: string): number => instantOf(date, time, TZ);
// The dates are in 2030, away from the periods other test files create: the emulator is shared, and
// their dispatcher runs move every due period. The clock is set before the org exists; the period is
// published before its stage starts (a stage in the past is refused), then the clock moves into it.
const CLOCK_START = instantOf('2029-12-27', '09:00', 'Asia/Jerusalem');
export const STAGE = {
  v: 1,
  id: 's1',
  method: 'open',
  startsAt: at('2029-12-27', '18:00'),
  endsAt: at('2030-01-03', '12:00'),
  params: { perMemberCap: 3 },
};
export const CUTOFF_HOURS = 12;

export let world: World;
export let org: SeededOrg;
export let other: SeededOrg;
export let periodId: string;
export let configVersion: number;
export let postId: string;
export const members: { who: Who; memberId: string }[] = [];

export type AnyAnswer = { ok: boolean; code?: string } & Record<string, unknown>;
export const call = (
  name: 'pickShift' | 'cancelMyShift',
  who: Who,
  input: object,
  requestId?: string,
): Promise<AnyAnswer> =>
  world.call(name, who, {
    orgId: org.orgId,
    input,
    ...(requestId === undefined ? {} : { requestId }),
  });
export const asAdmin = async (
  name: Parameters<World['call']>[0],
  input: unknown,
): Promise<AnyAnswer> => {
  const answer = (await world.call(name, org.admin, { orgId: org.orgId, input })) as AnyAnswer;
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};
export const shiftRef = (shiftId: string): FirebaseFirestore.DocumentReference =>
  world.db.doc(`orgs/${org.orgId}/periods/${periodId}/shifts/${shiftId}`);
export const shiftOn = (date: string): string => `${typeId}_${date}`;
export let typeId: string;
export const pick = (who: Who, shiftId: string, requestId?: string): Promise<AnyAnswer> =>
  call('pickShift', who, { periodId, shiftId, configVersion }, requestId);
export const cancel = (who: Who, shiftId: string): Promise<AnyAnswer> =>
  call('cancelMyShift', who, { periodId, shiftId });

export async function audit(action: string): Promise<ReturnType<typeof parseAudit>[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/audit`).get();
  return snap.docs.map((doc) => parseAudit(doc.data())).filter((e) => e.action === action);
}

/** Reads the period's config version again, after a change that moves it on. */
export async function refreshConfigVersion(): Promise<void> {
  configVersion = Number(
    (await world.db.doc(`orgs/${org.orgId}/periods/${periodId}`).get()).get('configVersion'),
  );
}

/** Seeds the file's org, its catalogue, its week and its members before its tests. */
export function usePickingOrg(label: string): void {
  beforeAll(async () => {
    world = await createWorld();
    world.advance(CLOCK_START - world.deps.now());
    org = await seedOrg(world, label);
    other = await seedOrg(world, `${label}-other`);
    const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
    const nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
    postId = String(
      (
        await asAdmin('saveCatalogueItem', {
          type: 'posts',
          data: { name: 'Gate', requiredQualificationIds: [] },
        })
      ).id,
    );
    typeId = String(
      (
        await asAdmin('saveCatalogueItem', {
          type: 'shiftTypes',
          data: {
            name: 'Night',
            postId,
            startLocal: '22:00',
            endLocal: '06:00',
            timeCategoryId: nightCategoryId,
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            headcount: 1,
          },
        })
      ).id,
    );
    await asAdmin('updateOrg', {
      settings: { ...suggestedSettings(), selfCancelCutoffHours: CUTOFF_HOURS },
    });
    const stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    periodId = String(
      (
        await asAdmin('createPeriod', {
          name: 'Week',
          startDate: '2030-01-06',
          endDate: '2030-01-12',
          copyStages: false,
        })
      ).periodId,
    );
    await asAdmin('updatePeriod', {
      periodId,
      stages: [STAGE],
      rules: {
        ...stored.defaultRules,
        total: { min: 0, max: 5 },
        quotas: [],
        noConsecutive: [],
        restHours: 0,
      },
    });
    // Enough members for the places, so publishing is feasible.
    for (const label of ['first', 'second', 'third']) {
      members.push(await seedMember(world, org, `picker-${label}`));
    }
    await asAdmin('publishPeriod', { periodId });
    world.advance(STAGE.startsAt - world.deps.now() + 1);
    configVersion = Number(
      (await world.db.doc(`orgs/${org.orgId}/periods/${periodId}`).get()).get('configVersion'),
    );
  }, 120_000);
  afterAll(() => world.close());
}
