// The super-admin's usage numbers: the last-active date `syncProfile` records, the live join
// requests in `listOrgs`, one org's numbers as the nightly job reads them, and the snapshot it stores.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { instantOf, parseUsageDaily, parseUser, wallClock } from '@shift-grid/rules';
import { readOrgUsage, runUsageStats } from '../../src/orgs/usage.ts';
import { createWorld, seedMember, seedOrg, type SeededOrg, type World } from './world.ts';

let world: World;
let org: SeededOrg;
let member: Awaited<ReturnType<typeof seedMember>>;
let pending: Awaited<ReturnType<typeof seedMember>>;

beforeAll(async () => {
  world = await createWorld();
  org = await seedOrg(world, 'usage');
  member = await seedMember(world, org, 'usage-member');
  pending = await seedMember(world, org, 'usage-pending', false);
});

afterAll(async () => {
  await world.close();
});

describe('the last active date', () => {
  it('syncProfile records the UTC date, and moves it on a later day', async () => {
    const who = world.user('usage-active');
    expect((await world.call('syncProfile', who)).ok).toBe(true);
    const first = parseUser((await world.db.doc(`users/${who.uid}`).get()).data());
    expect(first.lastActiveDate).toBe(wallClock(world.deps.now(), 'UTC').date);

    world.advance(2 * 86_400_000);
    await world.call('syncProfile', who);
    const later = parseUser((await world.db.doc(`users/${who.uid}`).get()).data());
    expect(later.lastActiveDate).toBe(wallClock(world.deps.now(), 'UTC').date);
    expect(later.lastActiveDate).not.toBe(first.lastActiveDate);
  });
});

describe('the live org list', () => {
  it('gives the waiting join requests with the active members', async () => {
    const answer = await world.call('listOrgs', world.superAdmin);
    if (!answer.ok) throw new Error('listOrgs');
    expect(answer.orgs.find((item) => item.orgId === org.orgId)).toMatchObject({
      activeMembers: 2,
      pendingJoins: 1,
    });
  });
  it('is refused to an org admin who is not the super-admin', async () => {
    const answer = await world.call('listOrgs', org.admin);
    expect(answer.ok).toBe(false);
  });
});

describe("one org's numbers, as the nightly job reads them", () => {
  it('counts members by role and status and finds the last admin action', async () => {
    const now = world.deps.now();
    const { input, failed } = await readOrgUsage(world.db.doc(`orgs/${org.orgId}`), now, now);
    expect(failed).toBe(0);
    expect(input.status).toBe('active');
    expect(input.members).toHaveLength(3);
    expect(input.members.filter((m) => m.status === 'pending')).toHaveLength(1);
    expect(input.members.filter((m) => m.role === 'admin')).toHaveLength(1);
    // Approving the join request was the admin's last action.
    expect(input.lastAdminActionAt).not.toBeNull();
    expect(input.activePeriodShifts).toBeNull();
  });
});

describe('the nightly snapshot', () => {
  const night = instantOf('2033-01-10', '01:20', 'UTC');

  it('waits for 01:00 UTC, stores the day before once a night, and holds no uid or member ID', async () => {
    // The dispatcher state is shared by every run against this emulator: start from an earlier night.
    await world.db
      .doc('platform/dispatcher')
      .set({ v: 1, statsDate: '2033-01-01' }, { merge: true });
    expect(await runUsageStats(world.db, instantOf('2033-01-10', '00:40', 'UTC'), 0)).toBeNull();
    const snapshot = await runUsageStats(world.db, night, 3);
    expect(snapshot?.date).toBe('2033-01-09');
    expect(snapshot?.operations.integrityMismatches).toBe(3);

    const stored = await world.db.doc('platform/stats/daily/2033-01-09').get();
    const parsed = parseUsageDaily(stored.data());
    expect(parsed.date).toBe('2033-01-09');
    const text = JSON.stringify(stored.data());
    for (const secret of [org.admin.uid, member.who.uid, pending.who.uid, member.memberId]) {
      expect(text).not.toContain(secret);
    }
    expect(await runUsageStats(world.db, night + 3_600_000, 0)).toBeNull();
  });
});
