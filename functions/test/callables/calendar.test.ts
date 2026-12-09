// The personal calendar link and feed. The feed reads only this file's org (its shift query
// names the org), so it is safe in the shared emulator. May 2032. Runs with `npm run test:emulator`.
import { instantOf, parseOrg, suggestedSettings } from '@shift-grid/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { serveFeed } from '../../src/calendar/feed.ts';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

const TZ = 'Asia/Jerusalem';
const at = (date: string, time: string): number => instantOf(date, time, TZ);
const STAGE = {
  v: 1,
  id: 'open1',
  method: 'open',
  startsAt: at('2032-04-20', '18:00'),
  endsAt: at('2032-04-25', '12:00'),
  params: { perMemberCap: null },
};
const BEFORE = at('2032-04-26', '09:00');

let world: World;
let org: SeededOrg;
let periodId: string;
let draftId: string;
let typeId: string;
let ann: { who: Who; memberId: string };
let bob: { who: Who; memberId: string };

type AnyAnswer = { ok: boolean } & Record<string, unknown>;
const asAdmin = async (name: Parameters<World['call']>[0], input: unknown): Promise<AnyAnswer> => {
  const answer = (await world.call(name, org.admin, { orgId: org.orgId, input })) as AnyAnswer;
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};
const assign = (period: string, date: string, memberId: string) =>
  asAdmin('assignShift', {
    periodId: period,
    shiftId: `${typeId}_${date}`,
    memberId,
    acceptedWarnings: [],
    reason: null,
  });
const linkFor = async (who: Who): Promise<string> => {
  const answer = (await world.call('createCalendarLink', who, { input: {} })) as AnyAnswer;
  if (!answer.ok) throw new Error('no link');
  return String(answer.url);
};
const pathOf = (url: string): string => new URL(url).pathname;
const unfolded = (body: string): string[] => body.replace(/\r\n /g, '').split('\r\n');

beforeAll(async () => {
  world = await createWorld();
  world.advance(at('2032-04-18', '09:00') - world.deps.now());
  org = await seedOrg(world, 'calendar');
  const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
  const nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
  const post = await asAdmin('saveCatalogueItem', {
    type: 'posts',
    data: { name: 'North, Gate', requiredQualificationIds: [] },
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
      headcount: 2,
    },
  });
  typeId = String(type.id);
  await asAdmin('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
  const stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
  const rules = {
    ...stored.defaultRules,
    total: { min: 0, max: 5 },
    quotas: [],
    noConsecutive: [],
    restHours: 8,
  };
  const week = { startDate: '2032-04-25', endDate: '2032-05-01', copyStages: false };
  periodId = String((await asAdmin('createPeriod', { name: 'Week', ...week })).periodId);
  await asAdmin('updatePeriod', { periodId, stages: [STAGE], rules });
  ann = await seedMember(world, org, 'ann');
  bob = await seedMember(world, org, 'bob');
  await asAdmin('publishPeriod', { periodId });
  const next = { startDate: '2032-05-02', endDate: '2032-05-08', copyStages: false };
  draftId = String((await asAdmin('createPeriod', { name: 'Draft', ...next })).periodId);
  await assign(periodId, '2032-04-27', ann.memberId);
  await assign(periodId, '2032-04-28', bob.memberId);
  await assign(draftId, '2032-05-03', ann.memberId);
}, 120_000);
afterAll(() => world.close());

describe('createCalendarLink', () => {
  it('gives a feed address with a fresh token', async () => {
    const url = await linkFor(ann.who);
    expect(pathOf(url)).toMatch(/^\/cal\/v1_[A-Za-z0-9_-]{22}\.ics$/);
  });
});

describe('the calendar feed', () => {
  it('lists the member own published shifts, in the org zone, with a stable UID', async () => {
    const answer = await serveFeed(world.db, pathOf(await linkFor(ann.who)), BEFORE);
    expect(answer.status).toBe(200);
    expect(answer.headers['Content-Type']).toBe('text/calendar; charset=utf-8');
    expect(answer.headers['Cache-Control']).toBe('private, max-age=900');
    const lines = unfolded(answer.body);
    const uids = lines.filter((line) => line.startsWith('UID:'));
    expect(uids).toHaveLength(1);
    expect(uids[0]).toMatch(
      new RegExp(`^UID:${org.orgId}\\.${typeId}_2032-04-27\\.[^@]+@shift-grid\\.web\\.app$`),
    );
    // A night crosses midnight on the org's wall clock.
    expect(lines).toContain(`DTSTART;TZID=${TZ}:20320427T220000`);
    expect(lines).toContain(`DTEND;TZID=${TZ}:20320428T060000`);
    expect(lines).toContain('LOCATION:North\\, Gate');
    expect(lines.some((line) => line.startsWith('SUMMARY:Org calendar: Night'))).toBe(true);
    // Not the draft's shift, and nothing of the other member's.
    expect(answer.body).not.toContain('20320503');
    expect(answer.body).not.toContain('20320428T220000');
  });

  it('keeps a month back, and leaves out older shifts', async () => {
    const path = pathOf(await linkFor(ann.who));
    const later = at('2032-05-20', '09:00');
    expect((await serveFeed(world.db, path, later)).body).toContain('20320427T220000');
    const muchLater = at('2032-06-10', '09:00');
    expect((await serveFeed(world.db, path, muchLater)).body).not.toContain('BEGIN:VEVENT');
  });

  it('stops serving a link once it is replaced', async () => {
    const old = pathOf(await linkFor(bob.who));
    const current = pathOf(await linkFor(bob.who));
    expect((await serveFeed(world.db, old, BEFORE)).status).toBe(404);
    expect((await serveFeed(world.db, current, BEFORE)).status).toBe(200);
  });

  it('answers 404 for anything that is not a live token', async () => {
    for (const path of ['/cal/nothing.ics', '/cal/v1_AAAAAAAAAAAAAAAAAAAAAA.ics', '/other']) {
      expect((await serveFeed(world.db, path, BEFORE)).status).toBe(404);
    }
  });

  it('limits each token to 60 requests an hour', async () => {
    const path = pathOf(await linkFor(ann.who));
    for (let call = 0; call < 60; call += 1) await serveFeed(world.db, path, BEFORE + 1);
    const answer = await serveFeed(world.db, path, BEFORE + 2);
    expect(answer.status).toBe(429);
  }, 60_000);

  /** Sets fields on a document for one check, then puts the old values back. */
  async function whileSet(
    path: string,
    fields: Record<string, unknown>,
    check: () => Promise<void>,
  ) {
    const ref = world.db.doc(path);
    const before = (await ref.get()).data() ?? {};
    await ref.update(fields);
    try {
      await check();
    } finally {
      await ref.update(Object.fromEntries(Object.keys(fields).map((key) => [key, before[key]])));
    }
  }
  const hasEvents = async (path: string): Promise<boolean> =>
    (await serveFeed(world.db, path, BEFORE)).body.includes('BEGIN:VEVENT');

  it('leaves out a period whose status is not a published one (allow-list)', async () => {
    const path = pathOf(await linkFor(ann.who));
    expect(await hasEvents(path)).toBe(true);
    await whileSet(`orgs/${org.orgId}/periods/${periodId}`, { status: 'paused' }, async () => {
      expect(await hasEvents(path)).toBe(false);
    });
  });

  it('drops the shifts of a disabled org and of a member whose access is not active', async () => {
    const path = pathOf(await linkFor(ann.who));
    await whileSet(`orgs/${org.orgId}`, { status: 'disabled' }, async () => {
      expect(await hasEvents(path)).toBe(false);
    });
    await whileSet(`orgs/${org.orgId}/access/${ann.who.uid}`, { status: 'pending' }, async () => {
      expect(await hasEvents(path)).toBe(false);
    });
    expect(await hasEvents(path)).toBe(true);
  });

  it('drops the shifts of an org the member has left, past ones included', async () => {
    // Leaving removes only shifts still ahead, so the shift of 27.4 is already over when the
    // member leaves and stays assigned: the feed must drop it by the membership, not by the shift.
    const path = pathOf(await linkFor(ann.who));
    const afterShift = at('2032-04-29', '09:00');
    expect((await serveFeed(world.db, path, afterShift)).body).toContain('20320427T220000');
    world.advance(afterShift - world.deps.now());
    await asAdmin('removeMember', { memberId: ann.memberId, mode: 'remove' });
    const shift = await world.db
      .doc(`orgs/${org.orgId}/periods/${periodId}/shifts/${typeId}_2032-04-27`)
      .get();
    expect(JSON.stringify(shift.get('assignments'))).toContain(ann.memberId);
    const answer = await serveFeed(world.db, path, afterShift + 60 * 60 * 1000);
    expect(answer.status).toBe(200);
    expect(answer.body).not.toContain('BEGIN:VEVENT');
  });
});
