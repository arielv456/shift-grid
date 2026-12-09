// An admin's settings, catalogue and holiday calendar. Runs with `npm run test:emulator`.
import { parseAudit, parseHoliday, parseOrg, suggestedSettings } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { seedOrg } from './world.ts';
import { world, org, useAdminOrg, asAdmin, categoryIds } from './admin-setup.ts';

useAdminOrg('admin');

describe('settings, catalogue and holidays', () => {
  it('saves the self-cancel cutoff and logs the change with values, not names', async () => {
    const settings = { ...suggestedSettings(), selfCancelCutoffHours: 24 };
    expect(await asAdmin('updateOrg', { settings, name: 'Renamed org' })).toEqual({ ok: true });
    const saved = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    expect(saved.settings.selfCancelCutoffHours).toBe(24);
    const membership = await world.db.doc(`users/${org.admin.uid}/memberships/${org.orgId}`).get();
    expect(membership.get('orgName')).toBe('Renamed org');
    const log = await world.db
      .collection(`orgs/${org.orgId}/audit`)
      .where('action', '==', 'org.updateSettings')
      .get();
    const entry = parseAudit(log.docs[0]?.data());
    expect(entry).toMatchObject({
      actorUid: org.admin.uid,
      before: { 'settings.selfCancelCutoffHours': null },
      after: { 'settings.selfCancelCutoffHours': 24 },
    });
    expect(JSON.stringify(entry)).not.toContain('Renamed org');
  });

  it('logs a change of the default rules by rule, with values before and after', async () => {
    const current = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    const rules = { ...current.defaultRules, restHours: current.defaultRules.restHours + 1 };
    expect(await asAdmin('updateOrg', { defaultRules: rules })).toEqual({ ok: true });
    const log = await world.db
      .collection(`orgs/${org.orgId}/audit`)
      .where('action', '==', 'org.updateRules')
      .get();
    const entry = parseAudit(log.docs[0]?.data());
    expect(entry.before).toMatchObject({ restHours: current.defaultRules.restHours });
    expect(entry.after).toMatchObject({ restHours: rules.restHours });
  });

  it('refuses an empty save, a rule on an unknown category, and a time zone change once locked', async () => {
    expect(await asAdmin('updateOrg', {})).toEqual({ ok: false, code: 'NOTHING_TO_SAVE' });
    const current = parseOrg((await world.db.doc(`orgs/${org.orgId}`).get()).data());
    const badRules = {
      ...current.defaultRules,
      noConsecutive: [{ id: 'nc', selector: ['missing-category'] }],
    };
    expect(await asAdmin('updateOrg', { defaultRules: badRules })).toEqual({
      ok: false,
      code: 'UNKNOWN_ID',
    });
    expect(await asAdmin('updateOrg', { timezone: 'Europe/London' })).toEqual({ ok: true });
    // A draft's shift times were made in the current zone, so the zone waits until it is gone.
    const draft = await asAdmin('createPeriod', {
      name: 'Draft',
      startDate: '2027-03-07',
      endDate: '2027-03-13',
      copyStages: false,
    });
    expect(await asAdmin('updateOrg', { timezone: 'Asia/Jerusalem' })).toEqual({
      ok: false,
      code: 'TIMEZONE_DRAFTS',
    });
    expect(draft).toMatchObject({ ok: true });
    const periodId = 'periodId' in draft ? draft.periodId : '';
    expect(await asAdmin('deletePeriod', { periodId })).toEqual({ ok: true });
    await world.db.doc(`orgs/${org.orgId}`).update({ timezoneLocked: true });
    expect(await asAdmin('updateOrg', { timezone: 'Asia/Jerusalem' })).toEqual({
      ok: false,
      code: 'TIMEZONE_LOCKED',
    });
  });

  it('counts only the shifts under this org when it checks whether a post is in use', async () => {
    const post = await asAdmin('saveCatalogueItem', {
      type: 'posts',
      data: { name: 'Tower', requiredQualificationIds: [] },
    });
    if (!post.ok || !('id' in post)) throw new Error('setup');
    const other = await seedOrg(world, 'stray-shift');
    // A live period of this org, and a one-off shift stored under the other org that names this org,
    // that period and this post: misplaced, so it must not count.
    const period = world.db.doc(`orgs/${org.orgId}/periods/p-stray`);
    const stray = world.db.doc(`orgs/${other.orgId}/periods/p-stray/shifts/s-stray`);
    await period.set({ status: 'active' });
    await stray.set({
      orgId: org.orgId,
      periodId: 'p-stray',
      shiftTypeId: null,
      postId: post.id,
      timeCategoryId: null,
    });
    try {
      expect(
        await asAdmin('archiveCatalogueItem', { type: 'posts', id: post.id, archived: true }),
      ).toEqual({ ok: true });
    } finally {
      await Promise.all([period.delete(), stray.delete()]);
    }
  });

  it('builds a post and a shift type on live catalogue items, and archives instead of deleting', async () => {
    const post = await asAdmin('saveCatalogueItem', {
      type: 'posts',
      data: { name: 'Gate', requiredQualificationIds: [] },
    });
    if (!post.ok || !('id' in post)) throw new Error('setup');
    const categories = await categoryIds();
    const type = {
      name: 'Night',
      postId: post.id,
      startLocal: '22:00',
      endLocal: '06:00',
      timeCategoryId: categories['לילה'],
      daysOfWeek: [0, 1, 2],
      headcount: 2,
    };
    const made = await asAdmin('saveCatalogueItem', { type: 'shiftTypes', data: type });
    if (!made.ok || !('id' in made)) throw new Error('setup');
    // The Shabbat/holiday category is a calendar category: a shift type can't take it as its time.
    expect(
      await asAdmin('saveCatalogueItem', {
        type: 'shiftTypes',
        data: { ...type, timeCategoryId: categories['שבת/חג'] },
      }),
    ).toEqual({ ok: false, code: 'UNKNOWN_ID' });
    // A post a live shift type still uses can't be archived; the shift type goes first.
    const archivePost = { type: 'posts', id: post.id, archived: true };
    expect(await asAdmin('archiveCatalogueItem', archivePost)).toEqual({
      ok: false,
      code: 'IN_USE',
    });
    expect(
      await asAdmin('archiveCatalogueItem', { type: 'shiftTypes', id: made.id, archived: true }),
    ).toEqual({ ok: true });
    expect(await asAdmin('archiveCatalogueItem', archivePost)).toEqual({ ok: true });
    const archived = await world.db.doc(`orgs/${org.orgId}/posts/${post.id}`).get();
    expect(archived.exists && archived.get('archivedAt') !== null).toBe(true);
    expect(await asAdmin('saveCatalogueItem', { type: 'shiftTypes', data: type })).toEqual({
      ok: false,
      code: 'UNKNOWN_ID',
    });
    expect(
      await asAdmin('archiveCatalogueItem', {
        type: 'categories',
        id: categories['שבת/חג'],
        archived: true,
      }),
    ).toEqual({ ok: false, code: 'SYSTEM_ITEM' });
  });

  it('switches a holiday off and adds a manual date; the yearly fill overwrites neither', async () => {
    const { fillHolidays } = await import('../../src/holidays/fill.ts');
    const before = await world.db.collection(`orgs/${org.orgId}/holidays`).limit(1).get();
    const date = before.docs[0]?.id ?? '';
    expect(await asAdmin('saveHoliday', { date, enabled: false })).toEqual({ ok: true });
    expect(await asAdmin('saveHoliday', { date: '2027-02-31', enabled: true, name: 'X' })).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
    });
    expect(await asAdmin('saveHoliday', { date: '2027-03-01', enabled: true })).toEqual({
      ok: false,
      code: 'NAME_REQUIRED',
    });
    expect(
      await asAdmin('saveHoliday', { date: '2027-03-01', enabled: true, name: 'Local day' }),
    ).toEqual({ ok: true });
    expect(await fillHolidays(world.db, org.orgId, 2026)).toBe(0);
    const [off, manual] = await world.db.getAll(
      world.db.doc(`orgs/${org.orgId}/holidays/${date}`),
      world.db.doc(`orgs/${org.orgId}/holidays/2027-03-01`),
    );
    expect(parseHoliday(off?.data())).toMatchObject({ enabled: false, source: 'auto' });
    expect(parseHoliday(manual?.data())).toMatchObject({ source: 'manual', name: 'Local day' });
  });
});
