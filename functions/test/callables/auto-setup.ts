// Shared setup for the preferences and auto-assign tests: an org with a nightly shift of one
// place, a published week in June 2033 with a preferences stage then an auto stage, a draft for the next
// week, three members and a second org. The bindings below are set by `useAutoOrg` before the tests run.
import {
  instantOf,
  parseAudit,
  parseDraft,
  parseOrg,
  parseOutbox,
  parseShift,
  suggestedSettings,
  type Org,
} from '@shift-grid/rules';
import { afterAll, beforeAll } from 'vitest';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

export const TZ = 'Asia/Jerusalem';
export const at = (date: string, time: string): number => instantOf(date, time, TZ);
// June 2033: away from the dates other test files use (the emulator is shared).
export const CLOCK_START = at('2033-05-25', '09:00');
export const PREFERENCES = {
  v: 1,
  id: 'prefs',
  method: 'preferences',
  startsAt: at('2033-06-01', '08:00'),
  endsAt: at('2033-06-02', '08:00'),
  params: {},
};
export const AUTO = {
  v: 1,
  id: 'auto',
  method: 'auto',
  startsAt: at('2033-06-02', '08:00'),
  endsAt: at('2033-06-03', '08:00'),
  params: { scope: 'all' },
};
export const QUIET = { checkStaffing: false, reminders: null };

export let world: World;
export let org: SeededOrg;
export let other: SeededOrg;
export let stored: Org;
export let periodId: string;
export let draftPeriodId: string;
export let typeId: string;
export const crew: Record<string, { who: Who; memberId: string }> = {};

export type AnyAnswer = { ok: boolean; code?: string } & Record<string, unknown>;
export const call = (
  name: Parameters<World['call']>[0],
  input: unknown,
  who: Who = org.admin,
  orgId = org.orgId,
): Promise<AnyAnswer> => world.call(name, who, { orgId, input });
export const asAdmin = async (
  name: Parameters<World['call']>[0],
  input: unknown,
): Promise<AnyAnswer> => {
  const answer = await call(name, input);
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};
export const shiftOn = (date: string): string => `${typeId}_${date}`;
export const member = (label: string): { who: Who; memberId: string } => {
  const found = crew[label];
  if (!found) throw new Error(`no member ${label}`);
  return found;
};
export const draftOf = async (
  draftId: string,
  period = periodId,
): Promise<ReturnType<typeof parseDraft>> =>
  parseDraft(
    (await world.db.doc(`orgs/${org.orgId}/periods/${period}/drafts/${draftId}`).get()).data(),
  );
export const shiftOf = async (
  shiftId: string,
  period = periodId,
): Promise<ReturnType<typeof parseShift>> =>
  parseShift(
    (await world.db.doc(`orgs/${org.orgId}/periods/${period}/shifts/${shiftId}`).get()).data(),
  );
export async function auditOf(action: string): Promise<ReturnType<typeof parseAudit>[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/audit`).get();
  return snap.docs.map((doc) => parseAudit(doc.data())).filter((e) => e.action === action);
}
/** The audit entry of one draft: document IDs are random, so "the last one" is not a thing. */
export async function auditOfDraft(
  action: string,
  draftId: string,
): Promise<ReturnType<typeof parseAudit> | undefined> {
  return (await auditOf(action)).find((entry) => entry.params.draftId === draftId);
}
export async function outboxOf(template: string): Promise<ReturnType<typeof parseOutbox>[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/outbox`).get();
  return snap.docs.map((doc) => parseOutbox(doc.data())).filter((e) => e.template === template);
}
export const run = async (period = periodId): Promise<string> =>
  String((await asAdmin('runAutoAssign', { periodId: period, scope: 'all' })).draftId);

/** Seeds the org, its two weeks and its members before the tests. */
export function useAutoOrg(): void {
  beforeAll(async () => {
    world = await createWorld();
    world.advance(CLOCK_START - world.deps.now());
    org = await seedOrg(world, 'auto');
    other = await seedOrg(world, 'auto-other');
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
    stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    const rules = {
      ...stored.defaultRules,
      total: { min: 1, max: 3 },
      quotas: [],
      noConsecutive: [],
      restHours: 8,
    };
    for (const label of ['a', 'b', 'c'])
      crew[label] = await seedMember(world, org, `auto-${label}`);
    const create = async (name: string, startDate: string, endDate: string): Promise<string> =>
      String(
        (await asAdmin('createPeriod', { name, startDate, endDate, copyStages: false })).periodId,
      );
    periodId = await create('Week', '2033-06-05', '2033-06-11');
    await asAdmin('updatePeriod', { periodId, stages: [PREFERENCES, AUTO], rules });
    await asAdmin('publishPeriod', { periodId });
    draftPeriodId = await create('Next week', '2033-06-12', '2033-06-18');
    await asAdmin('updatePeriod', { periodId: draftPeriodId, rules });
  }, 120_000);
  afterAll(() => world.close());
}
