// An org at the scale target, built through the real callables: 200 members who joined by an org link
// and were approved, 6 posts × 3 shift types over 28 days (504 shifts, one place each), and a published
// period whose open stage the clock is then moved into. Dates are in 2031, so staging's dispatcher leaves
// the period alone while the run lasts.
import { instantOf, parseOrg, suggestedSettings } from '@shift-grid/rules';
import type { LoadWorld, Who } from './load-world.ts';

const TZ = 'Asia/Jerusalem';
const at = (date: string, time: string): number => instantOf(date, time, TZ);
export const SEED_CLOCK = at('2031-02-01', '09:00');
const STAGE = {
  v: 1,
  id: 'load',
  method: 'open',
  startsAt: at('2031-02-20', '18:00'),
  endsAt: at('2031-03-01', '12:00'),
  params: { perMemberCap: null },
};
const START_DATE = '2031-03-02';
const END_DATE = '2031-03-29';
export const POSTS = 6;
const SLOTS = [
  { name: 'Morning', startLocal: '06:00', endLocal: '14:00', categoryOrder: 0 },
  { name: 'Evening', startLocal: '14:00', endLocal: '22:00', categoryOrder: 1 },
  { name: 'Night', startLocal: '22:00', endLocal: '06:00', categoryOrder: 2 },
] as const;
export const SLOT_COUNT = SLOTS.length;
/** Allows 20 join requests per org an hour: the harness clock moves 3 minutes per join. */
const JOIN_STEP_MS = 3 * 60_000;

export type Seeded = {
  orgId: string;
  periodId: string;
  configVersion: number;
  members: Who[];
  /** `shiftId(post, slot, dayIndex)`: the generated shift's ID (`{typeId}_{date}`). */
  shiftId: (post: number, slot: number, day: number) => string;
  /** A moment inside the open stage. */
  pickClock: number;
};

function dateAt(day: number): string {
  const date = new Date(`${START_DATE}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + day);
  return date.toISOString().slice(0, 10);
}

function expectOk<T extends { ok: boolean }>(what: string, answer: T): T & { ok: true } {
  if (!answer.ok) throw new Error(`${what} failed: ${JSON.stringify(answer)}`);
  return answer as T & { ok: true };
}

async function seedCatalogue(world: LoadWorld, orgId: string, admin: Who): Promise<string[][]> {
  const categories = await world.db.collection(`orgs/${orgId}/categories`).get();
  const categoryAt = (order: number): string =>
    categories.docs.find((doc) => doc.get('order') === order)?.id ?? '';
  const save = async (data: object): Promise<string> =>
    String(
      expectOk(
        'saveCatalogueItem',
        (await world.call('saveCatalogueItem', admin, { orgId, input: data })) as {
          ok: boolean;
          id?: string;
        },
      ).id,
    );
  const typeIds: string[][] = [];
  for (let post = 0; post < POSTS; post++) {
    const postId = await save({
      type: 'posts',
      data: { name: `Post ${String(post + 1)}`, requiredQualificationIds: [] },
    });
    const row: string[] = [];
    for (const slot of SLOTS) {
      row.push(
        await save({
          type: 'shiftTypes',
          data: {
            name: `${slot.name} ${String(post + 1)}`,
            postId,
            startLocal: slot.startLocal,
            endLocal: slot.endLocal,
            timeCategoryId: categoryAt(slot.categoryOrder),
            daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
            headcount: 1,
          },
        }),
      );
    }
    typeIds.push(row);
  }
  return typeIds;
}

async function seedMembers(
  world: LoadWorld,
  orgId: string,
  admin: Who,
  count: number,
): Promise<Who[]> {
  const invite = expectOk(
    'createOrgInvite',
    (await world.call('createOrgInvite', admin, { orgId, input: { kind: 'org' } })) as {
      ok: boolean;
      token?: string;
    },
  );
  const members = Array.from({ length: count }, (_, index) => world.user(`m${String(index)}`));
  for (const member of members) {
    world.advance(JOIN_STEP_MS);
    expectOk(
      'redeemInvite',
      await world.call('redeemInvite', member, { input: { token: invite.token } }),
    );
    const access = await world.db.doc(`orgs/${orgId}/access/${member.uid}`).get();
    expectOk(
      'decideJoinRequest',
      await world.call('decideJoinRequest', admin, {
        orgId,
        input: { memberId: String(access.get('memberId')), decision: 'approve' },
      }),
    );
  }
  return members;
}

export async function seedOrg(world: LoadWorld, memberCount: number): Promise<Seeded> {
  world.setClock(SEED_CLOCK);
  const admin = world.user('admin');
  const created = expectOk(
    'createOrg',
    (await world.call('createOrg', world.superAdmin, {
      input: { name: `Load ${world.runId}`, firstAdminEmail: admin.email },
    })) as { ok: boolean; orgId?: string; inviteToken?: string | null },
  );
  const orgId = String(created.orgId);
  world.created.orgId = orgId;
  expectOk(
    'redeemInvite',
    await world.call('redeemInvite', admin, { input: { token: created.inviteToken } }),
  );
  const typeIds = await seedCatalogue(world, orgId, admin);
  const stored = parseOrg((await world.db.doc(`orgs/${orgId}`).get()).data());
  type AdminCall = 'updateOrg' | 'createPeriod' | 'updatePeriod' | 'publishPeriod';
  const asAdmin = async (name: AdminCall, input: object) =>
    expectOk(name, (await world.call(name, admin, { orgId, input })) as { ok: boolean });
  // Publishing needs the org's settings (the self-cancel rule), as an admin sets them first.
  await asAdmin('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
  const members = await seedMembers(world, orgId, admin, memberCount);
  const period = (await asAdmin('createPeriod', {
    name: 'Load',
    startDate: START_DATE,
    endDate: END_DATE,
    copyStages: false,
  })) as { periodId?: string };
  const periodId = String(period.periodId);
  await asAdmin('updatePeriod', {
    periodId,
    stages: [STAGE],
    rules: { ...stored.defaultRules, total: { min: 0, max: 10 }, quotas: [], noConsecutive: [] },
  });
  const published = await world.call('publishPeriod', admin, { orgId, input: { periodId } });
  if (!published.ok) {
    const issues = await world.db.doc(`orgs/${orgId}/periods/${periodId}/admin/feasibility`).get();
    throw new Error(`publishPeriod failed: ${JSON.stringify(issues.data() ?? published)}`);
  }
  const periodSnap = await world.db.doc(`orgs/${orgId}/periods/${periodId}`).get();
  return {
    orgId,
    periodId,
    configVersion: Number(periodSnap.get('configVersion')),
    members,
    shiftId: (post, slot, day) => `${typeIds[post]?.[slot] ?? ''}_${dateAt(day)}`,
    pickClock: STAGE.startsAt + 3_600_000,
  };
}
