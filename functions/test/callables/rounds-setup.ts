// Shared setup for the turns stage test: an org with a nightly shift of one place, a published
// week in January 2031 with a two-round turns stage, three members with a login and one without, and a
// fake clock set to the stage start. The bindings below are set by `useRoundsOrg` before the tests run.
import {
  instantOf,
  parseOrg,
  parseOutbox,
  parseRoundState,
  roundOrder,
  suggestedSettings,
  type RoundState,
} from '@shift-grid/rules';
import { afterAll, beforeAll } from 'vitest';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

export const TZ = 'Asia/Jerusalem';
export const at = (date: string, time: string): number => instantOf(date, time, TZ);
export const MINUTE = 60_000;
// 2031, away from every other test file's periods: the emulator and its dispatcher runs are shared.
export const CLOCK_START = at('2030-12-28', '09:00');
export const STAGE = {
  v: 1,
  id: 'turns',
  method: 'rounds',
  startsAt: at('2031-01-01', '10:00'),
  endsAt: at('2031-01-04', '10:00'),
  params: {
    rounds: 2,
    picksPerRound: 1,
    mode: 'turns',
    turnMinutes: 30,
    quietHours: { from: '23:00', to: '07:00' },
    order: 'lottery',
    orderBetweenRounds: 'reversed',
  },
} as const;

export type AnyAnswer = { ok: boolean; code?: string; params?: Record<string, unknown> } & Record<
  string,
  unknown
>;

export let world: World;
export let org: SeededOrg;
export let periodId: string;
export let configVersion: number;
export let typeId: string;
/** Members with a login, by member ID. */
export const people = new Map<string, Who>();
export let offlineId: string;

export const periodPath = (): string => `orgs/${org.orgId}/periods/${periodId}`;
export const call = (
  name: 'pickShift' | 'giveUpTurn' | 'cancelMyShift',
  who: Who,
  input: object,
): Promise<AnyAnswer> => world.call(name, who, { orgId: org.orgId, input });
export const asAdmin = async (
  name: Parameters<World['call']>[0],
  input: unknown,
): Promise<AnyAnswer> => {
  const answer = (await world.call(name, org.admin, { orgId: org.orgId, input })) as AnyAnswer;
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};
export const shiftOn = (date: string): string => `${typeId}_${date}`;
export const pick = (memberId: string, date: string): Promise<AnyAnswer> =>
  call('pickShift', whoOf(memberId), { periodId, shiftId: shiftOn(date), configVersion });
export const giveUp = (memberId: string): Promise<AnyAnswer> =>
  call('giveUpTurn', whoOf(memberId), { periodId, stageId: STAGE.id });
export function whoOf(memberId: string): Who {
  const who = people.get(memberId);
  if (!who) throw new Error(`no login for ${memberId}`);
  return who;
}

export async function round(): Promise<RoundState> {
  return parseRoundState((await world.db.doc(`${periodPath()}/rounds/${STAGE.id}`).get()).data());
}
export const current = (state: RoundState): string | undefined =>
  roundOrder(state.order, state.round, STAGE.params.orderBetweenRounds)[state.index];

export async function turnNotices(): Promise<ReturnType<typeof parseOutbox>[]> {
  const snap = await world.db
    .collection(`orgs/${org.orgId}/outbox`)
    .where('template', '==', 'turn.yours')
    .get();
  return snap.docs.map((doc) => parseOutbox(doc.data())).sort((a, b) => a.sendAt - b.sendAt);
}

/** Seeds the org, its week and its members, and moves the clock to the stage start. */
export function useRoundsOrg(): void {
  beforeAll(async () => {
    world = await createWorld();
    world.advance(CLOCK_START - world.deps.now());
    org = await seedOrg(world, 'rounds');
    const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
    const nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
    const postId = String(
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
    await asAdmin('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
    const stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    periodId = String(
      (
        await asAdmin('createPeriod', {
          name: 'Week',
          startDate: '2031-01-05',
          endDate: '2031-01-11',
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
    for (const label of ['ada', 'ben', 'cal']) {
      const seeded = await seedMember(world, org, `turns-${label}`);
      people.set(seeded.memberId, seeded.who);
    }
    offlineId = String(
      (await asAdmin('addMember', { displayName: 'Offline Member', phone: null })).memberId,
    );
    // The admin is an active member too; at a total maximum of 0 they never get a turn.
    await asAdmin('setOverride', {
      periodId,
      memberId: org.adminMemberId,
      total: { min: 0, max: 0 },
      quotas: {},
      reason: 'Not on the rota',
    });
    await asAdmin('publishPeriod', { periodId });
    configVersion = Number((await world.db.doc(periodPath()).get()).get('configVersion'));
    world.advance(STAGE.startsAt - world.deps.now());
  }, 120_000);
  afterAll(() => world.close());
}
