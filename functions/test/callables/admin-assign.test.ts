// An admin fills a gap and reminds members who haven't completed.
// The assignment re-checks the rules inside its transaction and asks again for a rule the admin did not
// confirm; the member is told and the change is logged. Ends with the nightly integrity check over
// the states those calls wrote. Runs with `npm run test:emulator`.
import {
  instantOf,
  parseMemberState,
  parseOrg,
  parseShift,
  parseShiftOverrides,
} from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { checkIntegrity, checkPeriodIntegrity } from '../../src/periods/integrity.ts';
import { newRequestId, seedMember } from './world.ts';
import {
  STAGE,
  at,
  world,
  org,
  other,
  periodId,
  nightCategoryId,
  draftId,
  asAdmin,
  shiftOn,
  shiftRef,
  member,
  assign,
  remind,
  auditOf,
  outboxOf,
  configVersion,
  oneOff,
  useAssignOrg,
} from './assign-setup.ts';

useAssignOrg('assign');

describe('an admin fills a gap', () => {
  it('assigns a member no rule stops, tells them, logs it, and updates their state', async () => {
    const { memberId } = member('free');
    const shiftId = shiftOn('2030-03-03');
    // A reason with nothing bent is not kept, so the audit must not say there is one.
    const answer = await assign(shiftId, memberId, { reason: 'Nobody else asked' });
    expect(answer).toMatchObject({ ok: true });
    const shift = parseShift((await shiftRef(shiftId).get()).data());
    expect(shift.assignedMemberIds).toEqual([memberId]);
    expect(shift.assignments[0]).toMatchObject({ source: 'admin', stageId: null, memberId });
    const state = parseMemberState(
      (
        await world.db.doc(`orgs/${org.orgId}/periods/${periodId}/memberStates/${memberId}`).get()
      ).data(),
    );
    expect(state.items.map((item) => [item.shiftId, item.source])).toEqual([[shiftId, 'admin']]);
    expect(state.complete).toBe(true);
    const notices = (await outboxOf('shift.assignedByAdmin')).filter((entry) =>
      entry.recipients.includes(memberId),
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]?.params).toMatchObject({ shiftId, date: '2030-03-03' });
    const logged = (await auditOf('assignment.admin')).filter((e) => e.shiftId === shiftId);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.params).toMatchObject({ overriddenRules: [], hasReason: false });
    expect((await shiftRef(shiftId).collection('admin').doc('overrides').get()).exists).toBe(false);
  });

  it('blocks admins too when the shift is full, and when the member is already on it', async () => {
    const shiftId = shiftOn('2030-03-03');
    expect(await assign(shiftId, member('done').memberId)).toMatchObject({
      ok: false,
      code: 'FULL',
    });
    expect(await assign(shiftId, member('free').memberId)).toMatchObject({
      ok: false,
      code: 'ALREADY_MINE',
    });
  });

  it('asks to confirm a rule the assignment bends, then records it with the reason', async () => {
    const { memberId } = member('exempt');
    const shiftId = shiftOn('2030-03-04');
    const first = await assign(shiftId, memberId);
    expect(first).toMatchObject({
      ok: false,
      code: 'NEEDS_CONFIRM',
      warnings: [{ code: 'RESTRICTED', params: { categoryId: nightCategoryId } }],
    });
    expect(parseShift((await shiftRef(shiftId).get()).data()).assignedMemberIds).toEqual([]);

    const reason = 'Covering for a neighbour this week';
    const second = await assign(shiftId, memberId, { accepted: [{ code: 'RESTRICTED' }], reason });
    expect(second).toMatchObject({ ok: true });
    const assignmentId = String(second.assignmentId);
    const overrides = parseShiftOverrides(
      (await shiftRef(shiftId).collection('admin').doc('overrides').get()).data(),
    );
    expect(overrides.byAssignment[assignmentId]).toEqual({
      overriddenRules: [{ code: 'RESTRICTED' }],
      reason,
      exception: false,
    });
    const logged = (await auditOf('assignment.admin')).find((e) => e.shiftId === shiftId);
    expect(logged?.params).toMatchObject({ overriddenRules: ['RESTRICTED'], hasReason: true });
    // The reason is free text: the audit entry never holds it.
    expect(JSON.stringify(logged)).not.toContain('neighbour');
  });

  it('names the quota rule it asks about, and needs that same rule confirmed', async () => {
    const quotaMember = await seedMember(world, org, 'assign-quota');
    const periodRef = world.db.doc(`orgs/${org.orgId}/periods/${periodId}`);
    const quotasBefore: unknown = (await periodRef.get()).get('rules.quotas');
    const noNights = {
      id: 'q-night',
      label: 'Nights',
      selector: [nightCategoryId],
      min: null,
      max: 0,
    };
    await periodRef.update({ 'rules.quotas': [noNights] });
    try {
      const shiftId = await oneOff('2030-03-08', '13:00', '15:00');
      const quotaWarning = { code: 'QUOTA_MAX', ruleId: 'q-night' };
      const asked = await assign(shiftId, quotaMember.memberId);
      expect(asked).toMatchObject({ ok: false, code: 'NEEDS_CONFIRM' });
      expect(JSON.stringify(asked.warnings)).toContain('"code":"QUOTA_MAX","ruleId":"q-night"');
      // Confirming the code alone is not confirming this rule.
      expect(
        await assign(shiftId, quotaMember.memberId, { accepted: [{ code: 'QUOTA_MAX' }] }),
      ).toMatchObject({ ok: false, code: 'NEEDS_CONFIRM' });
      const done = await assign(shiftId, quotaMember.memberId, { accepted: [quotaWarning] });
      expect(done).toMatchObject({ ok: true });
      const overrides = parseShiftOverrides(
        (await shiftRef(shiftId).collection('admin').doc('overrides').get()).data(),
      );
      expect(overrides.byAssignment[String(done.assignmentId)]?.overriddenRules).toEqual([
        quotaWarning,
      ]);
    } finally {
      await periodRef.update({ 'rules.quotas': quotasBefore });
    }
  });

  it('asks again when a rule appears after the sheet was drawn', async () => {
    const { who, memberId } = member('tired');
    // The admin's sheet for 08:00–12:00 on the 7th showed no warning, so nothing is confirmed. Before
    // they press assign, the member picks the night before, which ends at 06:00: two hours of rest.
    const night = shiftOn('2030-03-06');
    const later = await oneOff('2030-03-07', '08:00', '12:00');
    expect(
      await world.call('pickShift', who, {
        orgId: org.orgId,
        input: { periodId, shiftId: night, configVersion: await configVersion() },
      }),
    ).toMatchObject({ ok: true });
    const answer = await assign(later, memberId);
    expect(answer).toMatchObject({
      ok: false,
      code: 'NEEDS_CONFIRM',
      warnings: [{ code: 'REST', params: { restHours: 8, shiftId: night } }],
    });
    expect(parseShift((await shiftRef(later).get()).data()).assignedMemberIds).toEqual([]);
  });

  it('assigns a no-login member the admins manage', async () => {
    const added = await asAdmin('addMember', { displayName: 'Offline Member', phone: null });
    const memberId = String(added.memberId);
    expect(await assign(shiftOn('2030-03-07'), memberId)).toMatchObject({ ok: true });
  });

  it('refuses a member who left, and one from another org', async () => {
    const { memberId } = member('leaving');
    await asAdmin('removeMember', { memberId, mode: 'remove' });
    expect(await assign(shiftOn('2030-03-08'), memberId)).toMatchObject({
      ok: false,
      code: 'NOT_ACTIVE_MEMBER',
    });
    const outsider = await seedMember(world, other, 'assign-outsider');
    expect(await assign(shiftOn('2030-03-08'), outsider.memberId)).toMatchObject({
      ok: false,
      code: 'NOT_ACTIVE_MEMBER',
    });
    expect(
      parseShift((await shiftRef(shiftOn('2030-03-08')).get()).data()).assignedMemberIds,
    ).toEqual([]);
  });

  it('refuses a regular member', async () => {
    const answer = await assign(shiftOn('2030-03-08'), member('free').memberId, {
      who: member('free').who,
    });
    expect(answer).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  });

  it('gives the last place to exactly one of an admin assignment and a member pick', async () => {
    const shiftId = shiftOn('2030-03-09');
    const version = await configVersion();
    const answers = await Promise.all([
      assign(shiftId, member('done').memberId),
      world.call('pickShift', member('racer').who, {
        orgId: org.orgId,
        input: { periodId, shiftId, configVersion: version },
      }),
    ]);
    expect(answers.map((answer) => (answer.ok ? 'OK' : String(answer.code))).sort()).toEqual([
      'FULL',
      'OK',
    ]);
    expect(parseShift((await shiftRef(shiftId).get()).data()).assignedMemberIds).toHaveLength(1);
  });

  it('returns the first answer for a repeated request ID', async () => {
    const shiftId = await oneOff('2030-03-08', '08:00', '12:00');
    const requestId = newRequestId();
    const first = await assign(shiftId, member('free').memberId, { requestId });
    const again = await assign(shiftId, member('free').memberId, { requestId });
    expect(again).toEqual(first);
    expect(parseShift((await shiftRef(shiftId).get()).data()).assignments).toHaveLength(1);
  });

  it('tells nobody while the period is a draft: publishing does', async () => {
    const shiftId = await oneOff('2030-03-12', '08:00', '12:00', draftId);
    const before = (await outboxOf('shift.assignedByAdmin')).length;
    expect(await assign(shiftId, member('racer').memberId, { period: draftId })).toMatchObject({
      ok: true,
    });
    expect(await outboxOf('shift.assignedByAdmin')).toHaveLength(before);
  });

  it('on publishing, tells each member assigned in the draft once ("your shifts")', async () => {
    const created = await asAdmin('createPeriod', {
      name: 'Later week',
      startDate: '2030-03-17',
      endDate: '2030-03-23',
      copyStages: false,
    });
    const laterId = String(created.periodId);
    const stored = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    const rules = { ...stored.defaultRules, total: { min: 0, max: 3 }, quotas: [] };
    await asAdmin('updatePeriod', {
      periodId: laterId,
      // A stage that starts later: publishing refuses one already under way.
      stages: [
        {
          ...STAGE,
          id: 's-later',
          startsAt: at('2030-03-14', '18:00'),
          endsAt: at('2030-03-16', '12:00'),
        },
      ],
      rules: { ...rules, noConsecutive: [], restHours: 8 },
    });
    const racer = member('racer').memberId;
    for (const date of ['2030-03-18', '2030-03-20']) {
      const shiftId = await oneOff(date, '08:00', '12:00', laterId);
      expect(await assign(shiftId, racer, { period: laterId })).toMatchObject({ ok: true });
    }
    expect(await asAdmin('publishPeriod', { periodId: laterId })).toEqual({ ok: true });
    const told = (await outboxOf('period.yourShifts')).filter(
      (entry) => entry.params.periodId === laterId,
    );
    expect(told.map((entry) => entry.recipients)).toEqual([[racer]]);
  });
});

describe('an admin reminds members who have not completed', () => {
  it('reaches only active members still missing shifts, members with no state included', async () => {
    const fresh = await seedMember(world, org, 'assign-fresh');
    const others = await seedMember(world, other, 'assign-reminder-outsider');
    const offline = await asAdmin('addMember', { displayName: 'Unreachable Member', phone: null });
    const ids = [
      member('free').memberId, // complete: assigned one shift, the minimum is 1
      member('leaving').memberId, // left
      fresh.memberId, // no state document, owes one shift
      others.memberId, // another org's member
      String(offline.memberId), // no login: nothing can reach them
    ];
    const answer = await remind(ids);
    expect(answer).toEqual({ ok: true, sent: 1, skipped: 4 });
    const sent = await outboxOf('period.completeReminder');
    expect(sent.map((entry) => entry.recipients)).toEqual([[fresh.memberId]]);
    expect(sent[0]?.params).toEqual({ periodId });
    const logged = await auditOf('reminder.send');
    expect(logged.map((entry) => entry.memberIds)).toEqual([[fresh.memberId]]);
  });

  it('writes nothing when everyone named has completed', async () => {
    const before = (await outboxOf('period.completeReminder')).length;
    expect(await remind([member('free').memberId])).toEqual({ ok: true, sent: 0, skipped: 1 });
    expect(await outboxOf('period.completeReminder')).toHaveLength(before);
  });
});

describe('the nightly integrity check', () => {
  it('finds the states the callables wrote whole, and catches a simulated mismatch', async () => {
    const ref = world.db.doc(`orgs/${org.orgId}/periods/${periodId}`);
    expect(await checkPeriodIntegrity(ref)).toEqual([]);
    const assigned = parseShift((await shiftRef(shiftOn('2030-03-03')).get()).data())
      .assignments[0];
    if (!assigned) throw new Error('an assignment on 2030-03-03');
    const stateRef = ref.collection('memberStates').doc(assigned.memberId);
    const kept = (await stateRef.get()).get('items') as { assignmentId: string }[];
    await stateRef.update({ items: kept.filter((item) => item.assignmentId !== assigned.id) });
    try {
      expect(await checkPeriodIntegrity(ref)).toContainEqual({
        memberId: assigned.memberId,
        code: 'ITEM_MISSING',
        assignmentId: assigned.id,
      });
    } finally {
      await stateRef.update({ items: kept });
    }
  });

  it('runs once a UTC night, from 01:00, and reports by org and period', async () => {
    const night = instantOf('2030-03-20', '01:30', 'UTC');
    expect(await checkIntegrity(world.db, instantOf('2030-03-20', '00:30', 'UTC'))).toBeNull();
    const found = await checkIntegrity(world.db, night);
    expect(found?.filter((entry) => entry.orgId === org.orgId)).toEqual([]);
    expect(await checkIntegrity(world.db, night + 3_600_000)).toBeNull();
  });
});
