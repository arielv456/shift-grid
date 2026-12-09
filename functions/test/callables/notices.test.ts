// The notices the dispatcher writes on its own: stage opened and closing soon, the admins'
// under-staffed alert, the reminders before a shift, and the join request. `noticeOrg` runs for this
// file's org only, with the clock passed in; the cross-org runner would also write into other files' orgs
// in the shared emulator. April 2031: away from every other file's dates. Runs with `npm run test:emulator`.
import {
  instantOf,
  parseNotices,
  parseOrg,
  parseOutbox,
  suggestedSettings,
  type Org,
  type OutboxEntry,
} from '@shift-grid/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noticeOrg } from '../../src/notify/notices.ts';
import { createWorld, seedMember, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

const TZ = 'Asia/Jerusalem';
const HOUR = 60 * 60 * 1000;
const at = (date: string, time: string): number => instantOf(date, time, TZ);
const STAGE = {
  v: 1,
  id: 'open1',
  method: 'open',
  startsAt: at('2031-04-01', '18:00'),
  endsAt: at('2031-04-05', '12:00'),
  params: { perMemberCap: null },
};
const STAFFING = { checkStaffing: true, reminders: null };
const QUIET = { checkStaffing: false, reminders: null };

let world: World;
let org: SeededOrg;
let stored: Org;
let periodId: string;
let draftId: string;
let typeId: string;
const crew: string[] = [];
const crewWho: Who[] = [];

type AnyAnswer = { ok: boolean } & Record<string, unknown>;
const asAdmin = async (name: Parameters<World['call']>[0], input: unknown): Promise<AnyAnswer> => {
  const answer = (await world.call(name, org.admin, { orgId: org.orgId, input })) as AnyAnswer;
  if (!answer.ok) throw new Error(`${name} failed: ${JSON.stringify(answer)}`);
  return answer;
};
const shiftOn = (date: string): string => `${typeId}_${date}`;
const nightStart = (date: string): number => at(date, '22:00');

async function outboxOf(template: string): Promise<(OutboxEntry & { id: string })[]> {
  const snap = await world.db.collection(`orgs/${org.orgId}/outbox`).get();
  return snap.docs
    .map((doc) => ({ ...parseOutbox(doc.data()), id: doc.id }))
    .filter((entry) => entry.template === template);
}

beforeAll(async () => {
  world = await createWorld();
  world.advance(at('2031-03-30', '09:00') - world.deps.now());
  org = await seedOrg(world, 'notices');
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
  // The self-cancel cutoff has no suggested value: publishing waits for it.
  await asAdmin('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
  stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
  const rules = {
    ...stored.defaultRules,
    total: { min: 1, max: 3 },
    quotas: [],
    noConsecutive: [],
    restHours: 8,
  };
  const week = { startDate: '2031-04-06', endDate: '2031-04-12', copyStages: false };
  periodId = String((await asAdmin('createPeriod', { name: 'Week', ...week })).periodId);
  await asAdmin('updatePeriod', { periodId, stages: [STAGE], rules });
  for (const label of ['ann', 'bob', 'cy']) {
    const seeded = await seedMember(world, org, label);
    crew.push(seeded.memberId);
    crewWho.push(seeded.who);
  }
  await asAdmin('publishPeriod', { periodId });
  const next = { startDate: '2031-04-13', endDate: '2031-04-19', copyStages: false };
  draftId = String((await asAdmin('createPeriod', { name: 'Draft', ...next })).periodId);
  await asAdmin('updatePeriod', { periodId: draftId, stages: [{ ...STAGE, id: 'draft1' }], rules });
}, 120_000);
afterAll(() => world.close());

describe('stage notices', () => {
  it('announces nothing before the stage starts', async () => {
    expect(await noticeOrg(world.db, stored, STAGE.startsAt - 1, QUIET)).toBe(0);
  });

  it('announces a stage that opened to every active member, once, and never a draft stage', async () => {
    const now = STAGE.startsAt + 60_000;
    expect(await noticeOrg(world.db, stored, now, QUIET)).toBe(1);
    expect(await noticeOrg(world.db, stored, now + 5 * 60_000, QUIET)).toBe(0);
    const [opened, ...others] = await outboxOf('period.stageOpened');
    expect(others).toEqual([]);
    expect(opened?.recipients.sort()).toEqual([org.adminMemberId, ...crew].sort());
    expect(opened?.params).toMatchObject({ periodId, stageId: 'open1', date: '2031-04-05' });
    expect(opened?.params.time).toBe('12:00');
    const notices = await world.db.doc(`orgs/${org.orgId}/periods/${periodId}/admin/notices`).get();
    expect(parseNotices(notices.data()).openedStageIds).toEqual(['open1']);
  });

  it('says "closing soon" a day before the end, only to members not complete', async () => {
    // An admin assignment completes this member (total minimum 1).
    await asAdmin('assignShift', {
      periodId,
      shiftId: shiftOn('2031-04-08'),
      memberId: crew[0],
      acceptedWarnings: [],
      reason: null,
    });
    const closingAt = STAGE.endsAt - 24 * HOUR;
    expect(await noticeOrg(world.db, stored, closingAt - 60_000, QUIET)).toBe(0);
    expect(await noticeOrg(world.db, stored, closingAt, QUIET)).toBe(1);
    expect(await noticeOrg(world.db, stored, closingAt + HOUR, QUIET)).toBe(0);
    const [closing] = await outboxOf('period.stageClosing');
    expect(closing?.recipients.sort()).toEqual([org.adminMemberId, crew[1], crew[2]].sort());
  });
});

describe('the admins under-staffed alert', () => {
  it('alerts once per threshold, grouping the shifts of each', async () => {
    const first = nightStart('2031-04-06');
    // 47 hours before the first night: only that night is within 48 hours.
    expect(await noticeOrg(world.db, stored, first - 47 * HOUR, STAFFING)).toBe(1);
    expect(await noticeOrg(world.db, stored, first - 46 * HOUR, STAFFING)).toBe(0);
    // 23 hours before: the first night crosses 24, the second crosses 48.
    expect(await noticeOrg(world.db, stored, first - 23 * HOUR, STAFFING)).toBe(2);
    const alerts = await outboxOf('admin.understaffed');
    expect(alerts.map((entry) => [entry.params.withinHours, entry.params.shifts]).sort()).toEqual([
      [24, 1],
      [48, 1],
      [48, 1],
    ]);
    expect(alerts.every((entry) => entry.recipients.join() === org.adminMemberId)).toBe(true);
  });

  it('checks staffing only when the run is allowed to', async () => {
    const third = nightStart('2031-04-09');
    expect(await noticeOrg(world.db, stored, third - 47 * HOUR, QUIET)).toBe(0);
  });

  it('sends one digest per threshold when the shifts are in two periods', async () => {
    // The next week stands in for a published period for this test only; the draft is restored after.
    const draftRef = world.db.doc(`orgs/${org.orgId}/periods/${draftId}`);
    const wide = { ...stored, settings: { ...stored.settings, adminEmptyAlertsHours: [72] } };
    const before = (await outboxOf('admin.understaffed')).length;
    await draftRef.update({ status: 'scheduled' });
    try {
      // 72 hours from the evening of 11.4: the nights of 11.4 and 12.4 (this week), 13.4 (the next).
      const now = at('2031-04-11', '20:00');
      await noticeOrg(world.db, wide, now, STAFFING);
      const alerts = (await outboxOf('admin.understaffed')).filter(
        (entry) => entry.params.withinHours === 72,
      );
      expect(alerts.map((entry) => entry.params)).toEqual([
        { withinHours: 72, shifts: 3, missing: 3 },
      ]);
      await noticeOrg(world.db, wide, now + HOUR, STAFFING);
      expect(await outboxOf('admin.understaffed')).toHaveLength(before + 1);
      const marked = await world.db.doc(`${draftRef.path}/admin/notices`).get();
      expect(parseNotices(marked.data()).understaffed).toEqual([`${shiftOn('2031-04-13')}:72`]);
    } finally {
      await draftRef.update({ status: 'draft' });
    }
  });
});

describe('reminders before a shift', () => {
  const shiftStart = nightStart('2031-04-08');

  it('reminds the assigned member two hours before, once', async () => {
    const remindAt = shiftStart - 2 * HOUR;
    const window = { from: remindAt - 5 * 60_000, to: remindAt + 60_000 };
    const options = { checkStaffing: false, reminders: window };
    expect(await noticeOrg(world.db, stored, window.to, options)).toBe(1);
    expect(await noticeOrg(world.db, stored, window.to, options)).toBe(0);
    const reminders = await outboxOf('shift.reminder');
    expect(reminders.map((entry) => entry.recipients)).toEqual([[crew[0]]]);
    expect(reminders[0]?.id).toBe(`rem-${periodId}-${shiftOn('2031-04-08')}-h2`);
  });

  it('reminds the evening before at the org reminder time', async () => {
    const evening = at('2031-04-07', '20:00');
    const options = { checkStaffing: false, reminders: { from: evening - 60_000, to: evening } };
    expect(await noticeOrg(world.db, stored, evening, options)).toBe(1);
    const ids = (await outboxOf('shift.reminder')).map((entry) => entry.id);
    expect(ids).toContain(`rem-${periodId}-${shiftOn('2031-04-08')}-e2000`);
  });

  it('skips a member assigned after the reminder time', async () => {
    const shiftId = shiftOn('2031-04-09');
    await asAdmin('assignShift', {
      periodId,
      shiftId,
      memberId: crew[1],
      acceptedWarnings: [],
      reason: null,
    });
    const ref = world.db.doc(`orgs/${org.orgId}/periods/${periodId}/shifts/${shiftId}`);
    const assignments = (await ref.get()).get('assignments') as Record<string, unknown>[];
    const remindAt = nightStart('2031-04-09') - 2 * HOUR;
    await ref.update({
      assignments: assignments.map((item) => ({ ...item, at: new Date(remindAt + 60_000) })),
    });
    const options = { checkStaffing: false, reminders: { from: remindAt - 60_000, to: remindAt } };
    expect(await noticeOrg(world.db, stored, remindAt, options)).toBe(0);
  });

  it('reminds nobody of a shift they cancelled', async () => {
    const shiftId = shiftOn('2031-04-10');
    const [, , cyMemberId] = crew;
    const [, , cy] = crewWho;
    if (cyMemberId === undefined || cy === undefined) throw new Error('crew not seeded');
    // Members cancel only while a stage is open (CANCEL_STAGE).
    world.advance(Math.max(0, STAGE.startsAt + HOUR - world.deps.now()));
    await asAdmin('assignShift', {
      periodId,
      shiftId,
      memberId: cyMemberId,
      acceptedWarnings: [],
      reason: null,
    });
    const cancelled = await world.call('cancelMyShift', cy, {
      orgId: org.orgId,
      input: { periodId, shiftId },
    });
    expect(cancelled).toEqual({ ok: true });
    const remindAt = nightStart('2031-04-10') - 2 * HOUR;
    const options = { checkStaffing: false, reminders: { from: remindAt - 60_000, to: remindAt } };
    expect(await noticeOrg(world.db, stored, remindAt, options)).toBe(0);
    const reminders = await outboxOf('shift.reminder');
    expect(reminders.some((entry) => entry.params.shiftId === shiftId)).toBe(false);
  });
});

describe('join requests', () => {
  it('tells the admins of each request, without a name', async () => {
    const requests = await outboxOf('member.joinRequest');
    expect(requests.map((entry) => entry.params.memberId).sort()).toEqual([...crew].sort());
    expect(requests.every((entry) => entry.recipients.join() === org.adminMemberId)).toBe(true);
    expect(requests.every((entry) => entry.channels.join() === 'push')).toBe(true);
  });

  it('writes nothing for a draft period', async () => {
    const all = (await world.db.collection(`orgs/${org.orgId}/outbox`).get()).docs;
    expect(all.some((doc) => doc.get('params.periodId') === draftId)).toBe(false);
  });
});
