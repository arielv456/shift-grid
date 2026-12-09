// More members than places. The period publishes with a TOTAL_SUPPLY warning, not a refusal, and
// once every place is taken the "closing soon" notice skips the members nothing is left for. May 2031:
// away from every other file's dates. Runs with `npm run test:emulator`.
import { instantOf, parseOutbox, parseOrg, suggestedSettings, type Org } from '@shift-grid/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noticeOrg } from '../../src/notify/notices.ts';
import { createWorld, seedMember, seedOrg, type SeededOrg, type World } from './world.ts';

const TZ = 'Asia/Jerusalem';
const HOUR = 60 * 60 * 1000;
const at = (date: string, time: string): number => instantOf(date, time, TZ);
const STAGE = {
  v: 1,
  id: 'open1',
  method: 'open',
  startsAt: at('2031-05-01', '18:00'),
  endsAt: at('2031-05-05', '12:00'),
  params: { perMemberCap: null },
};
const QUIET = { checkStaffing: false, reminders: null };

let world: World;
let org: SeededOrg;
let stored: Org;
let periodId: string;
let typeId: string;
const crew: string[] = [];

type AnyAnswer = { ok: boolean } & Record<string, unknown>;
const call = (name: Parameters<World['call']>[0], input: unknown): Promise<AnyAnswer> =>
  world.call(name, org.admin, { orgId: org.orgId, input });
const asAdmin = async (name: Parameters<World['call']>[0], input: unknown): Promise<AnyAnswer> => {
  const answer = await call(name, input);
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};

async function seedCatalogue(): Promise<void> {
  const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
  const nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
  const post = await asAdmin('saveCatalogueItem', {
    type: 'posts',
    data: { name: 'Gate', requiredQualificationIds: [] },
  });
  const type = await asAdmin('saveCatalogueItem', {
    type: 'shiftTypes',
    data: {
      name: 'Night',
      postId: String(post.id),
      startLocal: '22:00',
      endLocal: '06:00',
      timeCategoryId: nightCategoryId,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      headcount: 1,
    },
  });
  typeId = String(type.id);
}

beforeAll(async () => {
  world = await createWorld();
  world.advance(at('2031-04-30', '09:00') - world.deps.now());
  org = await seedOrg(world, 'notices-full');
  await seedCatalogue();
  await asAdmin('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
  stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
  // Two nights, one place each; four members who each must do one.
  const rules = {
    ...stored.defaultRules,
    total: { min: 1, max: 1 },
    quotas: [],
    noConsecutive: [],
  };
  const days = { startDate: '2031-05-06', endDate: '2031-05-07', copyStages: false };
  periodId = String((await asAdmin('createPeriod', { name: 'Short', ...days })).periodId);
  await asAdmin('updatePeriod', { periodId, stages: [STAGE], rules });
  for (const label of ['ann', 'bob', 'cy'])
    crew.push((await seedMember(world, org, label)).memberId);
}, 120_000);
afterAll(() => world.close());

describe('more members than places', () => {
  it('publishes with the shortage as a warning', async () => {
    expect(await call('publishPeriod', { periodId })).toMatchObject({ ok: true });
    const doc = await world.db.doc(`orgs/${org.orgId}/periods/${periodId}/admin/feasibility`).get();
    expect(doc.get('issues')).toContainEqual(
      expect.objectContaining({ code: 'TOTAL_SUPPLY', severity: 'warning' }),
    );
  });

  it('says "closing soon" to nobody once every place is taken', async () => {
    for (const [index, date] of ['2031-05-06', '2031-05-07'].entries()) {
      const shiftId = `${typeId}_${date}`;
      const input = {
        periodId,
        shiftId,
        memberId: crew[index],
        acceptedWarnings: [],
        reason: null,
      };
      await asAdmin('assignShift', input);
    }
    await noticeOrg(world.db, stored, STAGE.startsAt + 60_000, QUIET);
    await noticeOrg(world.db, stored, STAGE.endsAt - 24 * HOUR, QUIET);
    const outbox = await world.db.collection(`orgs/${org.orgId}/outbox`).get();
    const closing = outbox.docs
      .map((doc) => parseOutbox(doc.data()))
      .filter((entry) => entry.template === 'period.stageClosing');
    // The admin and the third member still owe one, but no place is left for them.
    expect(closing.flatMap((entry) => entry.recipients)).toEqual([]);
  });
});
