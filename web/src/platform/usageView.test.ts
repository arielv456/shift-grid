import { describe, expect, it } from 'vitest';
import type { UsageDaily } from '@shift-grid/rules';
import {
  activeSeries,
  chartPoints,
  latest,
  orgRows,
  orgTotals,
  percent,
  type LiveOrg,
} from './usageView.ts';

const live = (orgId: string, overrides: Partial<LiveOrg> = {}): LiveOrg => ({
  orgId,
  name: `ארגון ${orgId}`,
  status: 'active',
  activeMembers: 3,
  pendingJoins: 0,
  ...overrides,
});

const snapshot = (date: string, activeDay: number, orgs: UsageDaily['orgs'] = {}): UsageDaily => ({
  v: 1,
  date,
  computedAt: 0,
  totals: {
    orgsActive: 0,
    orgsDisabled: 0,
    orgsWaitingForAdmin: 0,
    membersWithAccount: 0,
    membersNoLogin: 0,
    activeDay,
    active7: 0,
    active30: 0,
  },
  orgs,
  engagement: {
    invitesSent: 0,
    invitesUsed: 0,
    firstPickMedianMinutes: null,
    quotaMet: 0,
    quotaMembers: 0,
    swapsRequested: 0,
    swapsDone: 0,
    selfCancels: 0,
    periodsPublished: 0,
    periodsWithAuto: 0,
  },
  operations: { failedNotifications7: 0, integrityMismatches: null },
});

describe('orgTotals', () => {
  it('counts active, disabled, and active orgs with no member as waiting for a first admin', () => {
    const totals = orgTotals([
      live('a'),
      live('b', { status: 'disabled', activeMembers: 0 }),
      live('c', { activeMembers: 0 }),
    ]);
    expect(totals).toEqual({ total: 3, active: 2, disabled: 1, waiting: 1 });
  });
});

describe('percent', () => {
  it('rounds to a whole percent and is 0 for an empty whole', () => {
    expect(percent(13, 21)).toBe(62);
    expect(percent(0, 0)).toBe(0);
  });
});

describe('snapshots', () => {
  const list = [snapshot('2031-03-20', 5), snapshot('2031-03-18', 2), snapshot('2031-03-19', 4)];
  it('gives the active-users series oldest first', () => {
    expect(activeSeries(list).map((point) => point.count)).toEqual([2, 4, 5]);
  });
  it('finds the newest snapshot, or null before the first night', () => {
    expect(latest(list)?.date).toBe('2031-03-20');
    expect(latest([])).toBeNull();
  });
});

describe('orgRows', () => {
  it("keeps the live order and joins each org's numbers, null for an org the snapshot lacks", () => {
    const usage = {
      status: 'active' as const,
      members: 3,
      admins: 1,
      noLogin: 0,
      active7: 2,
      pendingJoins: 0,
      activePeriod: null,
      swapsThisMonth: 1,
      lastAdminActionDate: null,
    };
    const rows = orgRows([live('b'), live('a')], snapshot('2031-03-20', 0, { a: usage }));
    expect(rows.map((row) => [row.live.orgId, row.usage?.active7 ?? null])).toEqual([
      ['b', null],
      ['a', 2],
    ]);
  });
});

describe('chartPoints', () => {
  it('spreads the values across the width and scales them to the highest', () => {
    expect(chartPoints([0, 5, 10], 100, 50)).toBe('0,50 50,25 100,0');
  });
  it('stays flat at the bottom when every value is 0, and handles a single point', () => {
    expect(chartPoints([0, 0], 100, 50)).toBe('0,50 100,50');
    expect(chartPoints([3], 100, 50)).toBe('0,0');
  });
});
