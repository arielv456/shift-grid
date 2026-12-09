// Picks sent at the same moment: the transaction serializes picks of the last place and
// overlapping picks by one member, within a period and across neighbouring periods. Runs
// with `npm run test:emulator`.
import { parseShift } from '@shift-grid/rules';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedMember, type Who } from './world.ts';
import {
  STAGE,
  world,
  org,
  periodId,
  postId,
  call,
  asAdmin,
  shiftRef,
  shiftOn,
  pick,
  refreshConfigVersion,
  usePickingOrg,
} from './picking-setup.ts';

usePickingOrg('picking');

beforeAll(async () => {
  await asAdmin('createPeriod', {
    name: 'Draft',
    startDate: '2030-01-13',
    endDate: '2030-01-19',
    copyStages: false,
  });
}, 60_000);

describe('picks at the same moment (required tests)', () => {
  it('gives the last place to exactly one of many members', async () => {
    // Seeded one by one: invites have their own rate limit.
    const crowd: { who: Who; memberId: string }[] = [];
    for (const label of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) {
      crowd.push(await seedMember(world, org, label));
    }
    const shiftId = shiftOn('2030-01-12');
    const answers = await Promise.all(crowd.map(({ who }) => pick(who, shiftId)));
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    expect(answers.filter((answer) => !answer.ok).map((answer) => answer.code)).toEqual(
      Array.from({ length: crowd.length - 1 }, () => 'FULL'),
    );
    expect(parseShift((await shiftRef(shiftId).get()).data()).assignedMemberIds).toHaveLength(1);
  });

  it('lets one member take only one of two overlapping shifts sent together', async () => {
    const solo = await seedMember(world, org, 'solo');
    const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
    const nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
    const oneOff = String(
      (
        await asAdmin('saveShift', {
          periodId,
          postId,
          timeCategoryId: nightCategoryId,
          date: '2030-01-10',
          startLocal: '23:00',
          endLocal: '02:00',
          headcount: 1,
          note: null,
        })
      ).shiftId,
    );
    await refreshConfigVersion();
    const answers = await Promise.all([
      pick(solo.who, shiftOn('2030-01-10')),
      pick(solo.who, oneOff),
    ]);
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    expect(answers.find((answer) => !answer.ok)?.code).toBe('OVERLAP');
  });
});

describe('picks across a period boundary', () => {
  it('lets one member take only one of two overlapping shifts in neighbouring periods sent together', async () => {
    const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
    const nightCategoryId = categories.docs.find((doc) => doc.get('order') === 2)?.id ?? '';
    // The draft made for the week after is this period's neighbour.
    const periodSnap = await world.db.doc(`orgs/${org.orgId}/periods/${periodId}`).get();
    const next = String(periodSnap.get('nextPeriodId'));
    const rules: unknown = periodSnap.get('rules');
    const now = world.deps.now();
    await asAdmin('updatePeriod', {
      periodId: next,
      stages: [{ ...STAGE, id: 's2', startsAt: now + 60_000 }],
      rules,
    });
    // 23:00–07:00 on this period's last day overlaps 00:00–08:00 on the next period's first day.
    const late = String(
      (
        await asAdmin('saveShift', {
          periodId,
          postId,
          timeCategoryId: nightCategoryId,
          date: '2030-01-12',
          startLocal: '23:00',
          endLocal: '07:00',
          headcount: 1,
          note: null,
        })
      ).shiftId,
    );
    const early = String(
      (
        await asAdmin('saveShift', {
          periodId: next,
          postId,
          timeCategoryId: nightCategoryId,
          date: '2030-01-13',
          startLocal: '00:00',
          endLocal: '08:00',
          headcount: 1,
          note: null,
        })
      ).shiftId,
    );
    await asAdmin('publishPeriod', { periodId: next });
    world.advance(120_000);
    const nextVersion = Number(
      (await world.db.doc(`orgs/${org.orgId}/periods/${next}`).get()).get('configVersion'),
    );
    const member = await seedMember(world, org, 'picker-boundary');
    const answers = await Promise.all([
      call('pickShift', member.who, {
        periodId,
        shiftId: late,
        configVersion: Number(
          (await world.db.doc(`orgs/${org.orgId}/periods/${periodId}`).get()).get('configVersion'),
        ),
      }),
      call('pickShift', member.who, { periodId: next, shiftId: early, configVersion: nextVersion }),
    ]);
    expect(answers.map((answer) => (answer.ok ? 'OK' : answer.code)).sort()).toEqual([
      'OK',
      'OVERLAP',
    ]);
  });
});
