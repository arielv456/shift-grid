// The first period of an org from draft to archive: publishing behind feasibility,
// the dispatcher's status changes with a clock the test owns, and recurring periods.
// Every test here that runs the dispatcher stays in this one file: it moves the periods of every org in
// the shared emulator, so a second file running it at a later date would move this file's periods too.
// Runs with `npm run test:emulator`.
import {
  archiveInstant,
  parseFeasibility,
  parseShift,
  suggestedSettings,
  wallClock,
} from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { movePeriods } from '../../src/periods/dispatcher.ts';
import {
  asAdmin,
  at,
  audit,
  nightCategoryId,
  nightTypeId,
  ok,
  org,
  other,
  outbox,
  period,
  periodRef,
  stagesBefore,
  TZ,
  usePeriodsOrg,
  world,
  type AnyAnswer,
} from './periods-setup.ts';
import { seedMember } from './world.ts';

usePeriodsOrg('periods');

describe('creating a period', () => {
  let firstId: string;

  it('makes a draft with the org rules and one shift per shift type and date', async () => {
    const created = await ok('createPeriod', {
      name: 'First week',
      startDate: '2026-12-13',
      endDate: '2026-12-19',
      copyStages: true,
    });
    firstId = String(created.periodId);
    const stored = await period(firstId);
    expect(stored).toMatchObject({ status: 'draft', configVersion: 0, places: 14, stages: [] });
    expect(stored.nextTransitionAt).toBeNull();
    const shifts = await periodRef(firstId).collection('shifts').get();
    expect(shifts.size).toBe(7);
    const friday = parseShift(
      (await periodRef(firstId).collection('shifts').doc(`${nightTypeId}_2026-12-18`).get()).data(),
    );
    // Friday 22:00 is inside Shabbat, so the shift carries the calendar category too.
    expect(friday.categoryIds).toHaveLength(2);
    expect(wallClock(friday.endsAt, TZ)).toEqual({ date: '2026-12-19', time: '06:00' });
    const sunday = parseShift(
      (await periodRef(firstId).collection('shifts').doc(`${nightTypeId}_2026-12-13`).get()).data(),
    );
    expect(sunday.categoryIds).toEqual([nightCategoryId]);
  });

  it('refuses dates that overlap another period, are out of order or span too long', async () => {
    const dates = (startDate: string, endDate: string): Promise<AnyAnswer> =>
      asAdmin('createPeriod', { name: 'Clash', startDate, endDate, copyStages: false });
    expect(await dates('2026-12-19', '2026-12-25')).toEqual({ ok: false, code: 'OVERLAP' });
    expect(await dates('2026-12-01', '2026-12-13')).toEqual({ ok: false, code: 'OVERLAP' });
    expect(await dates('2026-12-25', '2026-12-20')).toEqual({ ok: false, code: 'INVALID_DATES' });
    expect(await dates('2026-02-30', '2026-03-05')).toEqual({ ok: false, code: 'INVALID_DATES' });
    expect(await dates('2027-01-01', '2027-06-01')).toEqual({ ok: false, code: 'INVALID_DATES' });
    // At most 92 days, both ends counted (2028 is a leap year).
    expect(await dates('2028-01-01', '2028-04-02')).toEqual({ ok: false, code: 'INVALID_DATES' });
    const longest = await dates('2028-01-01', '2028-04-01');
    expect(longest).toMatchObject({ ok: true });
    await ok('deletePeriod', { periodId: String(longest.periodId) });
  });

  it('blocks publishing while the self-cancel rule is not set, and while there is no stage', async () => {
    expect(await asAdmin('publishPeriod', { periodId: firstId })).toEqual({
      ok: false,
      code: 'NO_STAGES',
    });
    await ok('updatePeriod', { periodId: firstId, stages: stagesBefore('2026-12-13') });
    const detail = parseFeasibility(
      (await periodRef(firstId).collection('admin').doc('feasibility').get()).data(),
    );
    expect(detail.ok).toBe(false);
    expect(detail.issues.map((issue) => issue.code)).toContain('SETTINGS_INCOMPLETE');
    expect(await asAdmin('publishPeriod', { periodId: firstId })).toEqual({
      ok: false,
      code: 'NOT_FEASIBLE',
    });
    expect((await period(firstId)).status).toBe('draft');
  });

  it('refuses stages that overlap', async () => {
    const [stage] = stagesBefore('2026-12-13') as { startsAt: number }[];
    const clash = { ...stage, id: 's2', startsAt: (stage?.startsAt ?? 0) + 1000 };
    expect(await asAdmin('updatePeriod', { periodId: firstId, stages: [stage, clash] })).toEqual({
      ok: false,
      code: 'STAGE_ORDER',
    });
  });

  it('publishes once feasibility passes, fixes the time zone and plans the first transition', async () => {
    await ok('updateOrg', { settings: { ...suggestedSettings(), selfCancelCutoffHours: 12 } });
    // Saving the settings checks the draft again, so the editor never shows a stale result.
    const detail = parseFeasibility(
      (await periodRef(firstId).collection('admin').doc('feasibility').get()).data(),
    );
    expect(detail.issues.map((issue) => issue.code)).not.toContain('SETTINGS_INCOMPLETE');
    await ok('regenerateShifts', { periodId: firstId });
    expect(await asAdmin('publishPeriod', { periodId: firstId })).toEqual({ ok: true });
    const stored = await period(firstId);
    expect(stored).toMatchObject({ status: 'scheduled', feasibilityOk: true, configVersion: 1 });
    expect(stored.nextTransitionAt).toBe(at('2026-12-09', '20:00'));
    expect((await world.db.doc(`orgs/${org.orgId}`).get()).get('timezoneLocked')).toBe(true);
    expect(await asAdmin('publishPeriod', { periodId: firstId })).toEqual({
      ok: false,
      code: 'NOT_DRAFT',
    });
    expect(await asAdmin('deletePeriod', { periodId: firstId })).toEqual({
      ok: false,
      code: 'NOT_DRAFT',
    });
  });

  it('keeps another org out, and an ordinary member too', async () => {
    const member = await seedMember(world, org, 'plain');
    const input = { periodId: firstId };
    expect(await world.call('publishPeriod', other.admin, { orgId: org.orgId, input })).toEqual({
      ok: false,
      code: 'NOT_ALLOWED',
    });
    expect(await world.call('deletePeriod', member.who, { orgId: org.orgId, input })).toEqual({
      ok: false,
      code: 'NOT_ALLOWED',
    });
    // The other org's admin, in their own org, finds nothing under this period's ID.
    expect(await world.call('publishPeriod', other.admin, { orgId: other.orgId, input })).toEqual({
      ok: false,
      code: 'NOT_FOUND',
    });
  });

  describe('the dispatcher moves it along with the clock', () => {
    const statusAt = async (now: number): Promise<string> => {
      await movePeriods(world.db, now);
      return (await period(firstId)).status;
    };

    it('leaves it scheduled before the first stage', async () => {
      expect(await statusAt(at('2026-12-09', '19:55'))).toBe('scheduled');
    });

    it('makes it active when the stage starts, closed when it ends, archived after the last date', async () => {
      expect(await statusAt(at('2026-12-09', '20:00'))).toBe('active');
      expect((await period(firstId)).nextTransitionAt).toBe(at('2026-12-11', '12:00'));
      expect(await statusAt(at('2026-12-11', '11:59'))).toBe('active');
      expect(await statusAt(at('2026-12-11', '12:04'))).toBe('closed');
      const closed = await period(firstId);
      expect(closed.closedAt).toBe(at('2026-12-11', '12:04'));
      expect(closed.nextTransitionAt).toBe(archiveInstant('2026-12-19', TZ));
      expect(await statusAt(at('2026-12-19', '23:59'))).toBe('closed');
      expect(await statusAt(at('2026-12-20', '00:00'))).toBe('archived');
      const archived = await period(firstId);
      expect(archived.nextTransitionAt).toBeNull();
      expect(archived.closedAt).toBe(at('2026-12-11', '12:04'));
    });

    it('logs each change of status as the system, and refuses edits of an archived period', async () => {
      const entries = await audit('period.transition');
      expect(entries.map((entry) => entry.after?.status)).toEqual(
        expect.arrayContaining(['active', 'closed', 'archived']),
      );
      expect(entries.every((entry) => entry.actorUid === 'system')).toBe(true);
      expect(await asAdmin('updatePeriod', { periodId: firstId, name: 'Renamed' })).toEqual({
        ok: false,
        code: 'PERIOD_ARCHIVED',
      });
    });
  });
});

describe('a recurring period', () => {
  let weekId: string;
  const start = '2027-01-03';

  it('makes its successor as a draft on the day it is due, once', async () => {
    weekId = String(
      (
        await ok('createPeriod', {
          name: 'Recurring',
          startDate: start,
          endDate: '2027-01-09',
          copyStages: false,
        })
      ).periodId,
    );
    await ok('updatePeriod', {
      periodId: weekId,
      stages: stagesBefore(start),
      recurrence: { enabled: true, createDaysBefore: 5, autoPublish: false },
    });
    expect(await asAdmin('publishPeriod', { periodId: weekId })).toEqual({ ok: true });
    const due = at('2027-01-04', '00:00');
    expect((await movePeriods(world.db, due - 60_000)).created).toBe(0);
    expect((await movePeriods(world.db, due)).created).toBe(1);
    expect((await movePeriods(world.db, due + 300_000)).created).toBe(0);

    const nextId = (await period(weekId)).nextPeriodId ?? '';
    const next = await period(nextId);
    expect(next).toMatchObject({
      status: 'draft',
      startDate: '2027-01-10',
      endDate: '2027-01-16',
      createdBy: 'system',
      prevPeriodId: weekId,
      recurrence: { enabled: true, createDaysBefore: 5, autoPublish: false },
      places: 14,
    });
    // The stage keeps its weekday and hour.
    expect(next.stages.map((stage) => wallClock(stage.startsAt, TZ))).toEqual([
      { date: '2027-01-06', time: '20:00' },
    ]);
    expect(next.name).toMatch(/^10–16 /);
    expect((await periodRef(nextId).collection('shifts').get()).size).toBe(7);
    const notices = await outbox('period.recurringDraft');
    expect(notices).toHaveLength(1);
    expect(notices[0]?.recipients).toEqual([org.adminMemberId]);
    expect(notices[0]?.params).toEqual({ periodId: nextId });
  });

  it('stops recurring when the draft it made is deleted', async () => {
    const nextId = (await period(weekId)).nextPeriodId ?? '';
    await ok('deletePeriod', { periodId: nextId });
    const stored = await period(weekId);
    expect(stored.recurrence?.enabled).toBe(false);
    expect((await periodRef(nextId).collection('shifts').get()).size).toBe(0);
    expect((await movePeriods(world.db, at('2027-01-05', '00:00'))).created).toBe(0);
  });

  it('publishes the successor by itself when asked to and feasibility passes', async () => {
    await ok('updatePeriod', {
      periodId: weekId,
      recurrence: { enabled: true, createDaysBefore: 5, autoPublish: true },
    });
    const now = at('2027-01-05', '08:00');
    expect((await movePeriods(world.db, now)).created).toBe(1);
    const next = await period((await period(weekId)).nextPeriodId ?? '');
    expect(next).toMatchObject({
      status: 'scheduled',
      startDate: '2027-01-10',
      createdBy: 'system',
    });
    expect(next.nextTransitionAt).toBe(at('2027-01-06', '20:00'));
    expect(await outbox('period.autoPublishFailed')).toHaveLength(0);
    // The admins hear of a successor even when it was published by itself.
    expect(await outbox('period.recurringDraft')).toHaveLength(2);
  });

  it('keeps the successor a draft and tells the admins when a stage starts within the hour', async () => {
    const madeId = (await period(weekId)).nextPeriodId ?? '';
    // A published successor can't be deleted by a callable; the test removes it directly.
    await world.db.doc(`orgs/${org.orgId}/periods/${madeId}`).delete();
    await world.db.doc(`orgs/${org.orgId}/periods/${weekId}`).update({ nextPeriodId: null });
    // Off and on again asks for a successor again.
    await ok('updatePeriod', {
      periodId: weekId,
      recurrence: { enabled: false, createDaysBefore: 5, autoPublish: true },
    });
    await ok('updatePeriod', {
      periodId: weekId,
      recurrence: { enabled: true, createDaysBefore: 5, autoPublish: true },
    });
    // The successor's stage starts 2027-01-06 20:00; this run is 30 minutes before it.
    expect((await movePeriods(world.db, at('2027-01-06', '19:30'))).created).toBe(1);
    const next = await period((await period(weekId)).nextPeriodId ?? '');
    expect(next.status).toBe('draft');
    const failed = await outbox('period.autoPublishFailed');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.recipients).toEqual([org.adminMemberId]);
  });

  it('creates nothing over a period made by hand, and says so to the admins', async () => {
    const draftId = (await period(weekId)).nextPeriodId ?? '';
    await ok('deletePeriod', { periodId: draftId });
    await ok('createPeriod', {
      name: 'By hand',
      startDate: '2027-01-10',
      endDate: '2027-01-16',
      copyStages: false,
    });
    await ok('updatePeriod', {
      periodId: weekId,
      recurrence: { enabled: true, createDaysBefore: 5, autoPublish: false },
    });
    expect((await movePeriods(world.db, at('2027-01-06', '21:00'))).created).toBe(0);
    const skipped = await outbox('period.recurrenceSkipped');
    expect(skipped).toHaveLength(1);
    expect(skipped[0]?.params).toMatchObject({ periodId: weekId, startDate: '2027-01-10' });
    expect((await movePeriods(world.db, at('2027-01-06', '21:05'))).created).toBe(0);
    expect(await outbox('period.recurrenceSkipped')).toHaveLength(1);
  });
});
