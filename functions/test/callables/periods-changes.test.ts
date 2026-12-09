// Changes to a published period: rules that break assignments wait for the admin's
// decision, shifts change hours or go, and the people on them are told. Runs with `npm run test:emulator`.
import {
  parseMemberState,
  parseShift,
  parseViolationsDoc,
  wallClock,
  type RuleSet,
} from '@shift-grid/rules';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedMember } from './world.ts';
import {
  asAdmin,
  assign,
  audit,
  dayCategoryId,
  nightCategoryId,
  nightShiftId,
  ok,
  org,
  outbox,
  period,
  periodRef,
  postId,
  publishedWithMember,
  TZ,
  usePeriodsOrg,
  world,
} from './periods-setup.ts';

usePeriodsOrg('periods');

describe('changes after publishing', () => {
  let periodId: string;
  let memberId: string;
  const shiftId = nightShiftId;
  const rules = async (): Promise<RuleSet> => (await period(periodId)).rules;

  beforeAll(async () => {
    ({ periodId, memberId } = await publishedWithMember(['2027-02-07', '2027-02-09']));
  }, 60_000);

  it('asks for a decision when new rules break an assignment, and saves nothing yet', async () => {
    const tighter = { ...(await rules()), total: { min: 1, max: 1 } };
    const answer = await asAdmin('updatePeriod', { periodId, rules: tighter });
    expect(answer).toMatchObject({ ok: true, status: 'needsDecision' });
    // Of the two, the assignment made later is the one listed.
    expect(answer.violations).toEqual([
      {
        shiftId: shiftId('2027-02-09'),
        assignmentId: `a-${shiftId('2027-02-09')}-${memberId}`,
        memberId,
        code: 'TOTAL_MAX',
      },
    ]);
    expect((await rules()).total).toEqual({ min: 2, max: 2 });
  });

  it('keeps an assignment as a one-time exception when the admin says so', async () => {
    const tighter = { ...(await rules()), total: { min: 1, max: 1 } };
    const assignmentId = `a-${shiftId('2027-02-09')}-${memberId}`;
    const answer = await asAdmin('updatePeriod', {
      periodId,
      rules: tighter,
      resolutions: [{ shiftId: shiftId('2027-02-09'), assignmentId, action: 'exception' }],
    });
    expect(answer).toEqual({ ok: true, status: 'saved' });
    const shiftRef = periodRef(periodId).collection('shifts').doc(shiftId('2027-02-09'));
    // Members read the shift; the exception is kept only where admins read it.
    const raw = (await shiftRef.get()).get('assignments') as Record<string, unknown>[];
    expect(raw[0]).not.toHaveProperty('hasException');
    const allowed = await shiftRef.collection('admin').doc('overrides').get();
    expect(allowed.get(`byAssignment.${assignmentId}`)).toMatchObject({
      exception: true,
      overriddenRules: [{ code: 'TOTAL_MAX' }],
    });
    const stored = await period(periodId);
    expect(stored.rules.total).toEqual({ min: 1, max: 1 });
    expect(stored.configVersion).toBe(2);
    const logged = (await audit('period.update')).find((entry) => entry.after?.['total.max'] === 1);
    expect(logged?.before).toMatchObject({ 'total.min': 2, 'total.max': 2 });
    const state = parseMemberState(
      (await periodRef(periodId).collection('memberStates').doc(memberId).get()).data(),
    );
    expect(state.items).toHaveLength(2);
    // A kept exception is not offered again.
    const violations = parseViolationsDoc(
      (await periodRef(periodId).collection('admin').doc('violations').get()).data(),
    );
    expect(violations.violations).toEqual([]);
    // The overview lists it from the same document.
    expect(violations.exceptions).toEqual([
      {
        shiftId: shiftId('2027-02-09'),
        assignmentId,
        memberId,
        overriddenRules: [{ code: 'TOTAL_MAX' }],
      },
    ]);
  });

  it('cancels an assignment when the admin says so: the place reopens and the member is told', async () => {
    const third = await assign(periodId, shiftId('2027-02-11'), memberId);
    const same = await rules();
    const first = await asAdmin('updatePeriod', { periodId, rules: { ...same, restHours: 9 } });
    expect(first).toMatchObject({ ok: true, status: 'needsDecision' });
    const answer = await asAdmin('updatePeriod', {
      periodId,
      rules: { ...same, restHours: 9 },
      resolutions: [{ shiftId: shiftId('2027-02-11'), assignmentId: third, action: 'cancel' }],
    });
    expect(answer).toEqual({ ok: true, status: 'saved' });
    const shift = parseShift(
      (await periodRef(periodId).collection('shifts').doc(shiftId('2027-02-11')).get()).data(),
    );
    expect(shift).toMatchObject({ assignments: [], assignedMemberIds: [] });
    const state = parseMemberState(
      (await periodRef(periodId).collection('memberStates').doc(memberId).get()).data(),
    );
    expect(state.items.map((item) => item.shiftId)).not.toContain(shiftId('2027-02-11'));
    const notices = await outbox('shift.cancelledByRuleChange');
    expect(notices.at(-1)).toMatchObject({
      recipients: [memberId],
      params: { periodId, shiftId: shiftId('2027-02-11'), date: '2027-02-11' },
    });
    const removed = await audit('assignment.remove');
    expect(removed.at(-1)).toMatchObject({ memberIds: [memberId], periodId });
  });

  it('lets the admin choose who leaves when the headcount drops below those assigned', async () => {
    const second = (await seedMember(world, org, 'worker-two')).memberId;
    const date = '2027-02-12';
    await assign(periodId, shiftId(date), second);
    const extra = await assign(periodId, shiftId(date), org.adminMemberId);
    const input = {
      periodId,
      shiftId: shiftId(date),
      postId,
      timeCategoryId: nightCategoryId,
      date,
      startLocal: '22:00',
      endLocal: '06:00',
      headcount: 1,
      note: null,
    };
    const asked = await asAdmin('saveShift', input);
    expect(asked).toMatchObject({
      ok: true,
      status: 'needsDecision',
      overHeadcount: [{ shiftId: shiftId(date), assigned: 2, headcount: 1 }],
    });
    // A cancel of someone not on the shift decides nothing: the question stays open.
    const stranger = { shiftId: shiftId(date), assignmentId: 'a-not-on-it', action: 'cancel' };
    expect(await asAdmin('saveShift', { ...input, resolutions: [stranger] })).toMatchObject({
      status: 'needsDecision',
    });
    const answer = await asAdmin('saveShift', {
      ...input,
      resolutions: [{ shiftId: shiftId(date), assignmentId: extra, action: 'cancel' }],
    });
    expect(answer).toMatchObject({ ok: true, status: 'saved' });
    const shift = parseShift(
      (await periodRef(periodId).collection('shifts').doc(shiftId(date)).get()).data(),
    );
    expect(shift).toMatchObject({ headcount: 1, assignedMemberIds: [second] });
    expect((await outbox('shift.removedByAdmin')).at(-1)?.recipients).toEqual([org.adminMemberId]);
  });

  it('keeps the people on a shift whose hours change, tells them and updates their state', async () => {
    const date = '2027-02-12';
    const answer = await asAdmin('saveShift', {
      periodId,
      shiftId: shiftId(date),
      postId,
      timeCategoryId: nightCategoryId,
      date,
      startLocal: '23:00',
      endLocal: '05:00',
      headcount: 1,
      note: null,
    });
    expect(answer).toMatchObject({ ok: true, status: 'saved' });
    const moved = (await outbox('shift.moved')).at(-1);
    expect(moved?.params).toMatchObject({ startLocal: '23:00', endLocal: '05:00' });
    expect(moved?.recipients).toHaveLength(1);
    const state = parseMemberState(
      (
        await periodRef(periodId)
          .collection('memberStates')
          .doc(moved?.recipients[0] ?? '')
          .get()
      ).data(),
    );
    expect(wallClock(state.items[0]?.startsAt ?? 0, TZ).time).toBe('23:00');

    // A new post for the same hours is a change the people on it hear of too.
    const north = String(
      (
        await ok('saveCatalogueItem', {
          type: 'posts',
          data: { name: 'North', requiredQualificationIds: [] },
        })
      ).id,
    );
    const before = (await outbox('shift.moved')).length;
    const input = {
      periodId,
      shiftId: shiftId(date),
      timeCategoryId: nightCategoryId,
      date,
      startLocal: '23:00',
      endLocal: '05:00',
      headcount: 1,
      note: null,
    };
    await ok('saveShift', { ...input, postId: north });
    const notices = await outbox('shift.moved');
    expect(notices).toHaveLength(before + 1);
    expect(notices.some((notice) => notice.params.postId === north)).toBe(true);
    await ok('saveShift', { ...input, postId });
  });

  it('adds a one-off shift, and deletes a shift with people only after confirmation', async () => {
    const added = await ok('saveShift', {
      periodId,
      postId,
      timeCategoryId: dayCategoryId,
      date: '2027-02-10',
      startLocal: '08:00',
      endLocal: '12:00',
      headcount: 3,
      note: 'Extra',
    });
    const oneOff = parseShift(
      (await periodRef(periodId).collection('shifts').doc(String(added.shiftId)).get()).data(),
    );
    expect(oneOff).toMatchObject({ shiftTypeId: null, headcount: 3, categoryIds: [dayCategoryId] });
    expect((await period(periodId)).places).toBe(16);
    expect(
      await asAdmin('saveShift', {
        periodId,
        postId,
        timeCategoryId: dayCategoryId,
        date: '2027-02-14',
        startLocal: '08:00',
        endLocal: '12:00',
        headcount: 1,
        note: null,
      }),
    ).toEqual({ ok: false, code: 'OUT_OF_PERIOD' });

    const taken = { periodId, shiftId: shiftId('2027-02-07') };
    expect(await asAdmin('deleteShift', { ...taken, isConfirmed: false })).toEqual({
      ok: false,
      code: 'HAS_ASSIGNMENTS',
      params: { count: 1 },
    });
    expect(await asAdmin('deleteShift', { ...taken, isConfirmed: true })).toEqual({ ok: true });
    expect((await outbox('shift.deleted')).at(-1)?.recipients).toEqual([memberId]);
    const state = parseMemberState(
      (await periodRef(periodId).collection('memberStates').doc(memberId).get()).data(),
    );
    expect(state.items.map((item) => item.shiftId)).toEqual([shiftId('2027-02-09')]);
    // "Generate from templates" brings back only what is missing.
    expect(await asAdmin('regenerateShifts', { periodId })).toEqual({ ok: true, added: 1 });

    // A shift with people that has already started is kept as history.
    const startedRef = periodRef(periodId).collection('shifts').doc(shiftId('2027-02-09'));
    const original = (await startedRef.get()).get('startsAt') as unknown;
    await startedRef.update({ startsAt: new Date(world.deps.now() - 60_000) });
    expect(
      await asAdmin('deleteShift', { periodId, shiftId: shiftId('2027-02-09'), isConfirmed: true }),
    ).toEqual({ ok: false, code: 'STARTED' });
    await startedRef.update({ startsAt: original });
  });
});
