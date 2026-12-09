// Creating a period without publishing it: filling in a new recurring shift and
// a repeated request, and the holiday calendar the dispatcher keeps filled. Runs with
// `npm run test:emulator`.
import { describe, expect, it } from 'vitest';
import { fillCalendars } from '../../src/periods/dispatcher.ts';
import {
  asAdmin,
  DAY_MS,
  dayCategoryId,
  nightTypeId,
  ok,
  org,
  other,
  periodRef,
  postId,
  usePeriodsOrg,
  world,
} from './periods-setup.ts';

usePeriodsOrg('periods');

describe('creating a period', () => {
  it('fills in one new recurring shift only, when the editor names it', async () => {
    const created = await ok('createPeriod', {
      name: 'Fill one',
      startDate: '2029-01-07',
      endDate: '2029-01-13',
      copyStages: false,
    });
    const fillId = String(created.periodId);
    const shifts = periodRef(fillId).collection('shifts');
    // One night shift is removed by hand: filling in the new recurring shift must not bring it back.
    await ok('deleteShift', {
      periodId: fillId,
      shiftId: `${nightTypeId}_2029-01-08`,
      isConfirmed: false,
    });
    const dayTypeId = String(
      (
        await ok('saveCatalogueItem', {
          type: 'shiftTypes',
          data: {
            name: 'Morning',
            postId,
            startLocal: '06:00',
            endLocal: '14:00',
            timeCategoryId: dayCategoryId,
            daysOfWeek: [0, 2],
            headcount: 1,
          },
        })
      ).id,
    );
    const input = { periodId: fillId, shiftTypeId: dayTypeId };
    expect(await asAdmin('regenerateShifts', input)).toEqual({ ok: true, added: 2 });
    const stored = await shifts.get();
    expect(stored.docs.map((doc) => doc.id)).not.toContain(`${nightTypeId}_2029-01-08`);
    expect(stored.docs.filter((doc) => doc.get('shiftTypeId') === dayTypeId)).toHaveLength(2);
    expect(await asAdmin('regenerateShifts', input)).toEqual({ ok: true, added: 0 });
    expect(
      await asAdmin('regenerateShifts', { periodId: fillId, shiftTypeId: 'no-such-type' }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await world.call('regenerateShifts', other.admin, { orgId: org.orgId, input })).toEqual({
      ok: false,
      code: 'NOT_ALLOWED',
    });

    // Leave the shared org as it was for the tests that follow.
    await ok('archiveCatalogueItem', { type: 'shiftTypes', id: dayTypeId, archived: true });
    await ok('deletePeriod', { periodId: fillId });
  });

  it('does not create a second period when the same request is sent twice', async () => {
    const input = {
      name: 'Later',
      startDate: '2027-03-07',
      endDate: '2027-03-13',
      copyStages: false,
    };
    const options = { orgId: org.orgId, input, requestId: 'repeat-period-0001' };
    const first = await world.call('createPeriod', org.admin, options);
    const second = await world.call('createPeriod', org.admin, options);
    expect(second).toEqual(first);
    const all = await world.db.collection(`orgs/${org.orgId}/periods`).get();
    expect(all.docs.filter((doc) => doc.get('startDate') === '2027-03-07')).toHaveLength(1);
  });
});

describe('the holiday calendar is kept filled', () => {
  it('adds the dates an org lacks, once a month', async () => {
    const holidays = world.db.collection(`orgs/${other.orgId}/holidays`);
    const before = await holidays.get();
    const lost = before.docs[0];
    if (!lost) throw new Error('the org has no holidays');
    await lost.ref.delete();
    const now = Date.UTC(2026, 11, 20);
    await world.db.doc('platform/dispatcher').delete();
    await fillCalendars(world.db, now);
    expect((await holidays.get()).size).toBe(before.size);
    expect((await world.db.doc('platform/dispatcher').get()).get('holidaysMonth')).toBe('2026-12');
    await lost.ref.delete();
    await fillCalendars(world.db, now + DAY_MS);
    expect((await holidays.get()).size).toBe(before.size - 1);
  });
});
