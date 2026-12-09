// A member's marks in a `preferences` stage, and the admin's auto-assign draft — run,
// edit, discard and publish — plus the reminder for an `auto` stage nobody ran.
// Publishing re-checks every place member by member and resumes where it stopped; members of a published
// period hear once each. Runs with `npm run test:emulator`.
import { parseMemberState, parsePreferences } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { noticeOrg } from '../../src/notify/notices.ts';
import {
  PREFERENCES,
  AUTO,
  QUIET,
  world,
  org,
  other,
  stored,
  periodId,
  draftPeriodId,
  type AnyAnswer,
  call,
  asAdmin,
  shiftOn,
  member,
  draftOf,
  shiftOf,
  auditOf,
  auditOfDraft,
  outboxOf,
  run,
  useAutoOrg,
} from './auto-setup.ts';

useAutoOrg();

describe("a member's marks", () => {
  const save = (shiftId: string, mark: string, who = member('a').who): Promise<AnyAnswer> =>
    call('savePreference', { periodId, shiftId, mark }, who);
  const marksOf = async (memberId: string) =>
    parsePreferences(
      (
        await world.db.doc(`orgs/${org.orgId}/periods/${periodId}/preferences/${memberId}`).get()
      ).data(),
    ).byShift;

  it('refuses marks outside a preferences stage', async () => {
    expect(await save(shiftOn('2033-06-05'), 'cannot')).toMatchObject({
      ok: false,
      code: 'PERIOD_CLOSED',
    });
  });

  it('keeps "prefer" and "cannot", and stores "can" as no mark', async () => {
    world.advance(PREFERENCES.startsAt - world.deps.now() + 1);
    expect(await save(shiftOn('2033-06-05'), 'cannot')).toEqual({ ok: true });
    expect(await save(shiftOn('2033-06-06'), 'prefer')).toEqual({ ok: true });
    expect(await marksOf(member('a').memberId)).toEqual({
      [shiftOn('2033-06-05')]: 'cannot',
      [shiftOn('2033-06-06')]: 'prefer',
    });
    expect(await save(shiftOn('2033-06-06'), 'can')).toEqual({ ok: true });
    expect(await marksOf(member('a').memberId)).toEqual({ [shiftOn('2033-06-05')]: 'cannot' });
  });

  it('refuses an unknown shift, a draft period, and a member of another org', async () => {
    expect(await save('no-such-shift', 'prefer')).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(
      await call(
        'savePreference',
        { periodId: draftPeriodId, shiftId: shiftOn('2033-06-12'), mark: 'prefer' },
        member('a').who,
      ),
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(
      await call(
        'savePreference',
        { periodId, shiftId: shiftOn('2033-06-05'), mark: 'prefer' },
        other.admin,
      ),
    ).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  });
});

describe('the reminder for an auto stage nobody ran', () => {
  it('reminds the admins at the stage start and stays quiet once a draft was run', async () => {
    world.advance(AUTO.startsAt - world.deps.now() + 1);
    const now = world.deps.now();
    await noticeOrg(world.db, stored, now, QUIET);
    const reminders = (await outboxOf('admin.autoNotRun')).filter(
      (entry) => entry.params.periodId === periodId,
    );
    expect(reminders).toHaveLength(1);
    expect(reminders[0]?.recipients).toEqual([org.adminMemberId]);
    expect(reminders[0]?.params).toMatchObject({ stageId: 'auto', date: '2033-06-03' });
    await run();
    await noticeOrg(world.db, stored, AUTO.endsAt - 60 * 60_000, QUIET);
    expect(
      (await outboxOf('admin.autoNotRun')).filter((entry) => entry.params.periodId === periodId),
    ).toHaveLength(1);
  });
});

describe('the auto-assign draft', () => {
  let draftId: string;

  it('fills every place it can, respects "cannot", and keeps one draft per period', async () => {
    const first = (
      await world.db
        .collection(`orgs/${org.orgId}/periods/${periodId}/drafts`)
        .where('status', '==', 'draft')
        .get()
    ).docs[0]?.id;
    draftId = await run();
    expect((await draftOf(first ?? '')).status).toBe('discarded');
    const draft = await draftOf(draftId);
    expect(draft).toMatchObject({ status: 'draft', optimal: true, scope: 'all', unassigned: [] });
    expect(draft.assignments).toHaveLength(7);
    expect(draft.assignments).not.toContainEqual({
      shiftId: shiftOn('2033-06-05'),
      memberId: member('a').memberId,
    });
    expect((await shiftOf(shiftOn('2033-06-05'))).assignedMemberIds).toEqual([]);
    const runs = (await auditOf('draft.run')).filter((e) => e.periodId === periodId);
    expect(runs.find((e) => e.params.draftId === draftId)?.params).toMatchObject({
      assigned: 7,
      discarded: 1,
    });
  });

  it('is refused to an admin of another org', async () => {
    expect(
      await call('runAutoAssign', { periodId, scope: 'all' }, other.admin, org.orgId),
    ).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  });

  it('takes one place out, saying why it is empty, and refuses it twice', async () => {
    const draft = await draftOf(draftId);
    const target = draft.assignments[0];
    if (!target) throw new Error('empty draft');
    const input = { periodId, draftId, ...target };
    expect(await call('removeAutoDraftAssignment', input)).toEqual({ ok: true });
    const edited = await draftOf(draftId);
    expect(edited.assignments).toHaveLength(6);
    expect(edited.removed).toEqual([target]);
    const empty = edited.unassigned.find((item) => item.shiftId === target.shiftId);
    expect(empty?.places).toBe(1);
    expect(empty?.reasons).toContainEqual({ code: 'REMOVED', count: 1 });
    expect(await call('removeAutoDraftAssignment', input)).toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    });
    expect((await auditOfDraft('draft.edit', draftId))?.params).toMatchObject({
      draftId,
      removedMemberId: target.memberId,
    });
  });

  it('publishes what still fits, skips a place taken meanwhile, and tells each member once', async () => {
    const draft = await draftOf(draftId);
    const taken = draft.assignments[0];
    if (!taken) throw new Error('empty draft');
    // Someone else is assigned to a drafted place before publishing: that place is now FULL.
    const rival = [member('a'), member('b'), member('c')].find(
      (person) =>
        person.memberId !== taken.memberId &&
        draft.assignments.filter((item) => item.memberId === person.memberId).length < 3,
    );
    if (!rival) throw new Error('no rival');
    await asAdmin('assignShift', {
      periodId,
      shiftId: taken.shiftId,
      memberId: rival.memberId,
      acceptedWarnings: [],
      reason: null,
    });
    const answer = await call('publishAutoDraft', { periodId, draftId });
    expect(answer).toEqual({ ok: true, published: 5, skipped: 1 });
    const published = await draftOf(draftId);
    expect(published.status).toBe('published');
    expect(published.skipped).toEqual([{ ...taken, code: 'FULL' }]);
    for (const { shiftId, memberId } of draft.assignments.slice(1)) {
      const shift = await shiftOf(shiftId);
      expect(shift.assignedMemberIds).toEqual([memberId]);
      expect(shift.assignments[0]).toMatchObject({ source: 'auto', memberId });
    }
    const memberIds = [...new Set(draft.assignments.slice(1).map((item) => item.memberId))];
    const notices = (await outboxOf('shift.assignedByDraft')).filter(
      (entry) => entry.params.periodId === periodId,
    );
    expect(notices.map((entry) => entry.recipients[0]).sort()).toEqual(memberIds.sort());
    for (const memberId of memberIds) {
      const state = parseMemberState(
        (
          await world.db.doc(`orgs/${org.orgId}/periods/${periodId}/memberStates/${memberId}`).get()
        ).data(),
      );
      const mine = draft.assignments.slice(1).filter((item) => item.memberId === memberId);
      expect(state.items.filter((item) => item.source === 'auto')).toHaveLength(mine.length);
    }
    // Again: nothing new is written and nobody hears twice.
    expect(await call('publishAutoDraft', { periodId, draftId })).toEqual(answer);
    expect(
      (await outboxOf('shift.assignedByDraft')).filter(
        (entry) => entry.params.periodId === periodId,
      ),
    ).toHaveLength(notices.length);
    expect(await call('discardAutoDraft', { periodId, draftId })).toMatchObject({
      ok: false,
      code: 'NOT_DRAFT',
    });
  });

  it('discards a draft, which then cannot be published', async () => {
    const id = await run(draftPeriodId);
    expect(await call('discardAutoDraft', { periodId: draftPeriodId, draftId: id })).toEqual({
      ok: true,
    });
    expect((await draftOf(id, draftPeriodId)).status).toBe('discarded');
    expect(await call('publishAutoDraft', { periodId: draftPeriodId, draftId: id })).toMatchObject({
      ok: false,
      code: 'NOT_DRAFT',
    });
    expect((await auditOfDraft('draft.discard', id))?.params).toMatchObject({ draftId: id });
  });

  it('resumes a stopped publish without the members already done, and tells nobody in a draft period', async () => {
    const id = await run(draftPeriodId);
    const draft = await draftOf(id, draftPeriodId);
    const done = draft.assignments[0]?.memberId ?? '';
    // As a publish that stopped after its first member would leave it.
    await world.db
      .doc(`orgs/${org.orgId}/periods/${draftPeriodId}/drafts/${id}`)
      .update({ status: 'publishing', publishedMemberIds: [done] });
    expect(await call('discardAutoDraft', { periodId: draftPeriodId, draftId: id })).toMatchObject({
      ok: false,
      code: 'PUBLISHING',
    });
    expect(await call('runAutoAssign', { periodId: draftPeriodId, scope: 'all' })).toMatchObject({
      ok: false,
      code: 'PUBLISHING',
    });
    expect(await call('publishAutoDraft', { periodId: draftPeriodId, draftId: id })).toMatchObject({
      ok: true,
      skipped: 0,
    });
    for (const { shiftId, memberId } of draft.assignments) {
      const holders = (await shiftOf(shiftId, draftPeriodId)).assignedMemberIds;
      expect(holders).toEqual(memberId === done ? [] : [memberId]);
    }
    expect(
      (await outboxOf('shift.assignedByDraft')).filter(
        (entry) => entry.params.periodId === draftPeriodId,
      ),
    ).toEqual([]);
  });
});
