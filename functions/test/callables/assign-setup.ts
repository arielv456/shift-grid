// Shared setup for the admin assignment tests: an org with a nightly shift of one
// place, a published week in March 2030 whose open stage is running, members seeded the real way, a draft
// for the next week and a second org for the "another org" cases. Each test file seeds its own org under
// its own label (the emulator is shared). The bindings below are set by `useAssignOrg` before the file's
// tests run.
import { instantOf, parseAudit, parseOrg, parseOutbox, suggestedSettings } from '@shift-grid/rules';
import { afterAll, beforeAll } from 'vitest';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

export const TZ = 'Asia/Jerusalem';
export const at = (date: string, time: string): number => instantOf(date, time, TZ);
// March 2030: away from the dates other test files use (the emulator and its dispatcher are shared).
const CLOCK_START = at('2030-02-24', '09:00');
export const STAGE = {
  v: 1,
  id: 's1',
  method: 'open',
  startsAt: at('2030-02-24', '18:00'),
  endsAt: at('2030-03-02', '12:00'),
  params: { perMemberCap: null },
};

export let world: World;
export let org: SeededOrg;
export let other: SeededOrg;
export let periodId: string;
export let postId: string;
export let typeId: string;
export let nightCategoryId: string;
export let draftId: string;
export const crew: Record<string, { who: Who; memberId: string }> = {};

export type AnyAnswer = { ok: boolean; code?: string } & Record<string, unknown>;
export const asAdmin = async (
  name: Parameters<World['call']>[0],
  input: unknown,
): Promise<AnyAnswer> => {
  const answer = (await world.call(name, org.admin, { orgId: org.orgId, input })) as AnyAnswer;
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};
export const shiftOn = (date: string): string => `${typeId}_${date}`;
export const shiftRef = (shiftId: string, period = periodId): FirebaseFirestore.DocumentReference =>
  world.db.doc(`orgs/${org.orgId}/periods/${period}/shifts/${shiftId}`);
export const member = (label: string): { who: Who; memberId: string } => {
  const found = crew[label];
  if (!found) throw new Error(`no member ${label}`);
  return found;
};

export type AssignOptions = {
  accepted?: { code: string; ruleId?: string }[];
  reason?: string | null;
  requestId?: string;
  who?: Who;
  period?: string;
};
export const assign = (
  shiftId: string,
  memberId: string,
  options: AssignOptions = {},
): Promise<AnyAnswer> =>
  world.call('assignShift', options.who ?? org.admin, {
    orgId: org.orgId,
    input: {
      periodId: options.period ?? periodId,
      shiftId,
      memberId,
      acceptedWarnings: options.accepted ?? [],
      reason: options.reason ?? null,
    },
    ...(options.requestId === undefined ? {} : { requestId: options.requestId }),
  });
export const remind = (
  memberIds: string[],
  who: Who = org.admin,
  period = periodId,
): Promise<AnyAnswer> =>
  world.call('sendReminder', who, { orgId: org.orgId, input: { periodId: period, memberIds } });

export async function auditOf(action: string): Promise<ReturnType<typeof parseAudit>[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/audit`).get();
  return snap.docs.map((doc) => parseAudit(doc.data())).filter((e) => e.action === action);
}
export async function outboxOf(template: string): Promise<ReturnType<typeof parseOutbox>[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/outbox`).get();
  return snap.docs.map((doc) => parseOutbox(doc.data())).filter((e) => e.template === template);
}
export async function configVersion(): Promise<number> {
  const snap = await world.db.doc(`orgs/${org.orgId}/periods/${periodId}`).get();
  return Number(snap.get('configVersion'));
}
export async function oneOff(
  date: string,
  startLocal: string,
  endLocal: string,
  period = periodId,
): Promise<string> {
  const saved = await asAdmin('saveShift', {
    periodId: period,
    postId,
    timeCategoryId: nightCategoryId,
    date,
    startLocal,
    endLocal,
    headcount: 1,
    note: null,
  });
  return String(saved.shiftId);
}

/** Seeds the file's org, its catalogue, its week and its members before its tests. */
export function useAssignOrg(label: string): void {
  beforeAll(async () => {
    world = await createWorld();
    world.advance(CLOCK_START - world.deps.now());
    org = await seedOrg(world, label);
    other = await seedOrg(world, `${label}-other`);
    const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
    nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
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
    await asAdmin('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
    const stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    periodId = String(
      (
        await asAdmin('createPeriod', {
          name: 'Week',
          startDate: '2030-03-03',
          endDate: '2030-03-09',
          copyStages: false,
        })
      ).periodId,
    );
    await asAdmin('updatePeriod', {
      periodId,
      stages: [STAGE],
      rules: {
        ...stored.defaultRules,
        total: { min: 1, max: 3 },
        quotas: [],
        noConsecutive: [],
        restHours: 8,
      },
    });
    for (const label of ['free', 'tired', 'exempt', 'leaving', 'racer', 'done']) {
      crew[label] = await seedMember(world, org, `assign-${label}`);
    }
    await asAdmin('publishPeriod', { periodId });
    world.advance(STAGE.startsAt - world.deps.now() + 1);
    // After publishing, so feasibility at publish time is not about a member exempt from every shift.
    await asAdmin('updateMember', {
      memberId: member('exempt').memberId,
      restrictionCategoryIds: [nightCategoryId],
    });
    draftId = String(
      (
        await asAdmin('createPeriod', {
          name: 'Next week',
          startDate: '2030-03-10',
          endDate: '2030-03-16',
          copyStages: false,
        })
      ).periodId,
    );
  }, 120_000);
  afterAll(() => world.close());
}
