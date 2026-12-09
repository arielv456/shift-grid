import { describe, expect, it } from 'vitest';
import { parseUsageDaily } from './schema/platform.ts';
import { instantOf } from './time/zone.ts';
import {
  buildUsageSnapshot,
  firstPickMinutes,
  median,
  type OrgUsageInput,
  type UsageInput,
} from './usage.ts';

const NOW = instantOf('2031-03-21', '01:10', 'UTC');
const DATE = '2031-03-20';
const DAY = 86_400_000;

const org = (overrides: Partial<OrgUsageInput> = {}): OrgUsageInput => ({
  orgId: 'org-a',
  status: 'active',
  members: [],
  activePeriodShifts: null,
  swaps: [],
  lastAdminActionAt: null,
  invites: [],
  firstPickMinutes: [],
  closedPeriodStates: [],
  periodsPublished: 0,
  periodsWithAuto: 0,
  selfCancels: 0,
  ...overrides,
});

const input = (overrides: Partial<UsageInput> = {}): UsageInput => ({
  date: DATE,
  now: NOW,
  orgs: [],
  activeDates: new Map(),
  failedNotifications7: 0,
  integrityMismatches: null,
  ...overrides,
});

describe('median', () => {
  it('is null for no values', () => {
    expect(median([])).toBeNull();
  });
  it('takes the middle of an odd count, in any order', () => {
    expect(median([30, 5, 12])).toBe(12);
  });
  it('averages the two middle values of an even count and rounds', () => {
    expect(median([1, 2, 3, 6])).toBe(3);
    expect(median([10, 21])).toBe(16);
  });
});

describe('firstPickMinutes', () => {
  const start = instantOf('2031-03-15', '09:00', 'UTC');
  const stages = [
    { id: 'open-1', method: 'open' as const, startsAt: start },
    { id: 'manual-1', method: 'manual' as const, startsAt: start },
    { id: 'old', method: 'rounds' as const, startsAt: start - 40 * DAY },
  ];
  const pick = (memberId: string, minutes: number, extra = {}) => ({
    memberId,
    source: 'pick',
    stageId: 'open-1',
    at: start + minutes * 60_000,
    ...extra,
  });

  it("times each member's first pick in a picking stage that started in the window", () => {
    const assignments = [pick('m1', 90), pick('m1', 20), pick('m2', 180)];
    expect(firstPickMinutes(stages, assignments, NOW - 30 * DAY, NOW).sort()).toEqual([180, 20]);
  });
  it('ignores admin, auto and swap assignments, other stages and stages outside the window', () => {
    const assignments = [
      pick('m1', 5, { source: 'admin' }),
      pick('m2', 5, { stageId: 'manual-1' }),
      pick('m3', 5, { stageId: 'old', at: start - 40 * DAY + 60_000 }),
    ];
    expect(firstPickMinutes(stages, assignments, NOW - 30 * DAY, NOW)).toEqual([]);
  });
  it('never gives a negative time for a pick recorded before the stage start', () => {
    expect(firstPickMinutes(stages, [pick('m1', -3)], NOW - 30 * DAY, NOW)).toEqual([0]);
  });
});

describe('buildUsageSnapshot', () => {
  it('gives an empty platform zero counts and a valid document', () => {
    const snapshot = buildUsageSnapshot(input());
    expect(parseUsageDaily(snapshot)).toEqual(snapshot);
    expect(snapshot.totals).toEqual({
      orgsActive: 0,
      orgsDisabled: 0,
      orgsWaitingForAdmin: 0,
      membersWithAccount: 0,
      membersNoLogin: 0,
      activeDay: 0,
      active7: 0,
      active30: 0,
    });
    expect(snapshot.engagement.firstPickMedianMinutes).toBeNull();
  });

  it("counts an org's members, admins, no-login members and join requests", () => {
    const snapshot = buildUsageSnapshot(
      input({
        orgs: [
          org({
            members: [
              { uid: 'u1', role: 'admin', status: 'active' },
              { uid: 'u2', role: 'member', status: 'active' },
              { uid: null, role: 'member', status: 'active' },
              { uid: 'u3', role: 'member', status: 'pending' },
              { uid: 'u4', role: 'admin', status: 'left' },
            ],
          }),
        ],
      }),
    );
    expect(snapshot.orgs['org-a']).toMatchObject({
      members: 3,
      admins: 1,
      noLogin: 1,
      pendingJoins: 1,
    });
    expect(snapshot.totals).toMatchObject({ membersWithAccount: 2, membersNoLogin: 1 });
  });

  it('counts active users by their last active date: the day, 7 days and 30 days', () => {
    const activeDates = new Map([
      ['u1', '2031-03-21'],
      ['u2', DATE],
      ['u3', '2031-03-14'],
      ['u4', '2031-03-13'],
      ['u5', '2031-02-18'],
    ]);
    const snapshot = buildUsageSnapshot(
      input({
        activeDates,
        orgs: [
          org({
            members: [
              { uid: 'u1', role: 'admin', status: 'active' },
              { uid: 'u3', role: 'member', status: 'active' },
              { uid: 'u4', role: 'member', status: 'active' },
              { uid: 'u9', role: 'member', status: 'active' },
            ],
          }),
        ],
      }),
    );
    expect(snapshot.totals).toMatchObject({ activeDay: 2, active7: 3, active30: 4 });
    expect(snapshot.orgs['org-a']?.active7).toBe(2);
  });

  it("sums the active period's places and caps the taken places at each shift's headcount", () => {
    const snapshot = buildUsageSnapshot(
      input({
        orgs: [
          org({
            activePeriodShifts: [
              { headcount: 2, assigned: 1 },
              { headcount: 1, assigned: 2 },
              { headcount: 1, assigned: 0 },
            ],
          }),
          org({ orgId: 'org-b' }),
        ],
      }),
    );
    expect(snapshot.orgs['org-a']?.activePeriod).toEqual({ places: 4, taken: 2 });
    expect(snapshot.orgs['org-b']?.activePeriod).toBeNull();
  });

  it('counts swaps this month apart from the 30-day window, and the swaps done', () => {
    const swaps = [
      { createdAt: instantOf('2031-03-02', '10:00', 'UTC'), status: 'done' as const },
      { createdAt: instantOf('2031-02-25', '10:00', 'UTC'), status: 'declined' as const },
      { createdAt: instantOf('2031-02-01', '10:00', 'UTC'), status: 'done' as const },
    ];
    const snapshot = buildUsageSnapshot(input({ orgs: [org({ swaps })] }));
    expect(snapshot.orgs['org-a']?.swapsThisMonth).toBe(1);
    expect(snapshot.engagement).toMatchObject({ swapsRequested: 2, swapsDone: 1 });
  });

  it('tells orgs active, disabled and waiting for a first admin', () => {
    const admin = { uid: 'u1', role: 'admin' as const, status: 'active' as const };
    const snapshot = buildUsageSnapshot(
      input({
        orgs: [
          org({ members: [admin] }),
          org({ orgId: 'org-b', status: 'disabled', members: [admin] }),
          org({ orgId: 'org-c' }),
        ],
      }),
    );
    expect(snapshot.totals).toMatchObject({
      orgsActive: 2,
      orgsDisabled: 1,
      orgsWaitingForAdmin: 1,
    });
  });

  it('records the last admin action as a UTC date', () => {
    const at = instantOf('2031-03-19', '23:30', 'UTC');
    const snapshot = buildUsageSnapshot(input({ orgs: [org({ lastAdminActionAt: at })] }));
    expect(snapshot.orgs['org-a']?.lastAdminActionDate).toBe('2031-03-19');
  });

  it('adds up product use across orgs; org-wide join links are not personal invites', () => {
    const at = NOW - DAY;
    const snapshot = buildUsageSnapshot(
      input({
        failedNotifications7: 2,
        integrityMismatches: 0,
        orgs: [
          org({
            invites: [
              { createdAt: at, kind: 'member', uses: 1 },
              { createdAt: at, kind: 'firstAdmin', uses: 0 },
              { createdAt: at, kind: 'org', uses: 5 },
            ],
            firstPickMinutes: [10, 50],
            closedPeriodStates: [true, false, true],
            periodsPublished: 2,
            periodsWithAuto: 1,
            selfCancels: 3,
          }),
          org({ orgId: 'org-b', firstPickMinutes: [30], selfCancels: 1, periodsPublished: 1 }),
        ],
      }),
    );
    expect(snapshot.engagement).toEqual({
      invitesSent: 2,
      invitesUsed: 1,
      firstPickMedianMinutes: 30,
      quotaMet: 2,
      quotaMembers: 3,
      swapsRequested: 0,
      swapsDone: 0,
      selfCancels: 4,
      periodsPublished: 3,
      periodsWithAuto: 1,
    });
    expect(snapshot.operations).toEqual({ failedNotifications7: 2, integrityMismatches: 0 });
  });

  it('holds no uid anywhere in the stored document', () => {
    const snapshot = buildUsageSnapshot(
      input({
        activeDates: new Map([['uid-secret', DATE]]),
        orgs: [org({ members: [{ uid: 'uid-secret', role: 'admin', status: 'active' }] })],
      }),
    );
    expect(JSON.stringify(snapshot)).not.toContain('uid-secret');
  });
});
