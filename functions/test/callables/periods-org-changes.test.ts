// A published period follows changes made elsewhere in the org: a member's own limits, holidays,
// the catalogue and members' qualifications, with what no longer fits listed for a decision. The member
// holds the night of 9 Feb only, as after the shift changes in periods-changes.test.ts. Runs with
// `npm run test:emulator`.
import {
  parseFeasibility,
  parseMemberState,
  parseShift,
  parseViolationsDoc,
  type RuleSet,
} from '@shift-grid/rules';
import { beforeAll, describe, expect, it } from 'vitest';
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
  usePeriodsOrg,
  world,
  type AnyAnswer,
} from './periods-setup.ts';
import { seedMember } from './world.ts';

usePeriodsOrg('periods');

describe('changes made elsewhere after publishing', () => {
  let periodId: string;
  let memberId: string;
  const shiftId = nightShiftId;
  const rules = async (): Promise<RuleSet> => (await period(periodId)).rules;

  beforeAll(async () => {
    ({ periodId, memberId } = await publishedWithMember(['2027-02-09']));
  }, 60_000);

  it("sets a member's own limits for the period and recomputes what they miss", async () => {
    const quotaId = (await rules()).quotas[0]?.id ?? '';
    expect(
      await asAdmin('setOverride', {
        periodId,
        memberId,
        total: { min: 3, max: 3 },
        quotas: { [quotaId]: { min: null, max: 2 } },
        reason: 'Asked for more',
      }),
    ).toEqual({ ok: true });
    // Logged with values, never with the free-text reason.
    const logged = await audit('override.set');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ periodId, memberIds: [memberId] });
    expect(JSON.stringify(logged[0]?.after)).toContain('3');
    expect(JSON.stringify(logged[0])).not.toContain('Asked for more');
    const state = parseMemberState(
      (await periodRef(periodId).collection('memberStates').doc(memberId).get()).data(),
    );
    expect(state.complete).toBe(false);
    expect(state.missing).toContainEqual({ ruleId: 'total', deficit: 2 });
    expect(
      await asAdmin('setOverride', {
        periodId,
        memberId,
        total: null,
        quotas: { nope: { min: 0, max: 0 } },
        reason: null,
      }),
    ).toEqual({ ok: false, code: 'UNKNOWN_ID' });
    await ok('setOverride', { periodId, memberId, total: null, quotas: {}, reason: null });
    expect((await periodRef(periodId).collection('overrides').doc(memberId).get()).exists).toBe(
      false,
    );
  });

  it('recomputes shift categories when a holiday is added', async () => {
    const ref = periodRef(periodId).collection('shifts').doc(shiftId('2027-02-09'));
    expect(parseShift((await ref.get()).data()).categoryIds).toHaveLength(1);
    await ok('saveHoliday', { date: '2027-02-10', enabled: true, name: 'Local day', kind: 'chag' });
    // 22:00 on the 9th is the eve of the new holiday.
    expect(parseShift((await ref.get()).data()).categoryIds).toHaveLength(2);
    const state = parseMemberState(
      (await periodRef(periodId).collection('memberStates').doc(memberId).get()).data(),
    );
    expect(state.items[0]?.categoryIds).toHaveLength(2);
  });

  it('refuses to archive a category, post or qualification that is still in use', async () => {
    const archive = (type: string, id: string): Promise<AnyAnswer> =>
      asAdmin('archiveCatalogueItem', { type, id, archived: true });
    expect(await archive('categories', nightCategoryId)).toEqual({ ok: false, code: 'IN_USE' });
    expect(await archive('posts', postId)).toEqual({ ok: false, code: 'IN_USE' });
    const unused = await ok('saveCatalogueItem', {
      type: 'qualifications',
      data: { name: 'Spare' },
    });
    expect(await archive('qualifications', String(unused.id))).toEqual({ ok: true });
    // A post named only by a one-off shift of a live period is in use too.
    const tower = String(
      (
        await ok('saveCatalogueItem', {
          type: 'posts',
          data: { name: 'Tower', requiredQualificationIds: [] },
        })
      ).id,
    );
    await ok('saveShift', {
      periodId,
      postId: tower,
      timeCategoryId: dayCategoryId,
      date: '2027-02-13',
      startLocal: '08:00',
      endLocal: '12:00',
      headcount: 1,
      note: null,
    });
    expect(await archive('posts', tower)).toEqual({ ok: false, code: 'IN_USE' });
  });

  it('checks open periods again after a catalogue or a member change', async () => {
    const codes = async (): Promise<string[]> =>
      parseFeasibility(
        (await periodRef(periodId).collection('admin').doc('feasibility').get()).data(),
      ).issues.map((issue) => issue.code);
    const radio = String(
      (await ok('saveCatalogueItem', { type: 'qualifications', data: { name: 'Radio' } })).id,
    );
    const gate = (required: string[]): Promise<AnyAnswer> =>
      ok('saveCatalogueItem', {
        type: 'posts',
        id: postId,
        data: { name: 'Gate', requiredQualificationIds: required },
      });
    await gate([radio]);
    expect(await codes()).toContain('NO_QUALIFIED');
    await ok('updateMember', { memberId, qualificationIds: [radio] });
    expect(await codes()).not.toContain('NO_QUALIFIED');
    await gate([]);
  });

  it('refuses rules that name an unknown category before cancelling anyone', async () => {
    const second = (await seedMember(world, org, 'second')).memberId;
    await assign(periodId, shiftId('2027-02-11'), second);
    await assign(periodId, shiftId('2027-02-12'), second);
    const tighter = { ...(await rules()), total: { min: 0, max: 1 } };
    const asked = await asAdmin('updatePeriod', { periodId, rules: tighter });
    expect(asked).toMatchObject({ ok: true, status: 'needsDecision' });
    const listed = (asked.violations ?? []) as { shiftId: string; assignmentId: string }[];
    expect(listed.length).toBeGreaterThan(0);
    const broken = {
      ...tighter,
      noConsecutive: [...tighter.noConsecutive, { id: 'nc-bad', selector: ['no-such-category'] }],
    };
    expect(
      await asAdmin('updatePeriod', {
        periodId,
        rules: broken,
        resolutions: listed.map(({ shiftId: id, assignmentId }) => ({
          shiftId: id,
          assignmentId,
          action: 'cancel',
        })),
      }),
    ).toEqual({ ok: false, code: 'UNKNOWN_ID' });
    for (const { shiftId: id, assignmentId } of listed) {
      const shift = parseShift(
        (await periodRef(periodId).collection('shifts').doc(id).get()).data(),
      );
      expect(shift.assignments.map((assignment) => assignment.id)).toContain(assignmentId);
    }
  });

  it('keeps limits for members of the org only, not for a join request', async () => {
    const pending = await seedMember(world, org, 'pending-limits', false);
    expect(
      await asAdmin('setOverride', {
        periodId,
        memberId: pending.memberId,
        total: { min: 1, max: 1 },
        quotas: {},
        reason: null,
      }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('carries out only the decisions on what was found, from the list of what no longer fits', async () => {
    const date = '2027-02-08';
    const id = shiftId(date);
    const keeper = (await seedMember(world, org, 'keeper')).memberId;
    const lacker = (await seedMember(world, org, 'lacker')).memberId;
    const kept = await assign(periodId, id, keeper);
    const unfit = await assign(periodId, id, lacker);
    const night = String(
      (await ok('saveCatalogueItem', { type: 'qualifications', data: { name: 'Night' } })).id,
    );
    await ok('updateMember', { memberId: keeper, qualificationIds: [night] });
    const gate = (required: string[]): Promise<AnyAnswer> =>
      ok('saveCatalogueItem', {
        type: 'posts',
        id: postId,
        data: { name: 'Gate', requiredQualificationIds: required },
      });
    await gate([night]);
    const listed = parseViolationsDoc(
      (await periodRef(periodId).collection('admin').doc('violations').get()).data(),
    ).violations.filter((violation) => violation.shiftId === id);
    expect(listed.map((violation) => violation.assignmentId)).toEqual([unfit]);

    // The keeper is not on the list: a cancel or an exception for them is ignored.
    const answer = await asAdmin('resolveViolations', {
      periodId,
      resolutions: [
        { shiftId: id, assignmentId: unfit, action: 'cancel' },
        { shiftId: id, assignmentId: kept, action: 'cancel' },
        { shiftId: id, assignmentId: kept, action: 'exception' },
      ],
    });
    expect(answer).toEqual({ ok: true, status: 'saved' });
    const shift = parseShift((await periodRef(periodId).collection('shifts').doc(id).get()).data());
    expect(shift.assignedMemberIds).toEqual([keeper]);
    const overrides = await periodRef(periodId)
      .collection('shifts')
      .doc(id)
      .collection('admin')
      .doc('overrides')
      .get();
    expect(overrides.get(`byAssignment.${kept}`)).toBeUndefined();
    const told = (await outbox('shift.cancelledByRuleChange')).filter(
      (notice) => notice.params.shiftId === id,
    );
    expect(told.map((notice) => notice.recipients)).toEqual([[lacker]]);
    await gate([]);
  });
});
