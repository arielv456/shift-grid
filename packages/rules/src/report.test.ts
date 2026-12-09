import { describe, expect, it } from 'vitest';
import { shiftOn, TEMPLATE } from './fixtures.ts';
import { periodReport, rangeReport, type ReportMember, type ReportSwap } from './report.ts';

const member = (id: string, extra: Partial<ReportMember> = {}): ReportMember => ({
  id,
  override: null,
  hasLeft: false,
  ...extra,
});

describe('periodReport', () => {
  const evening = shiftOn('2031-03-02', 'evening', { id: 'eve', assignedMemberIds: ['m-1'] });
  const day = shiftOn('2031-03-01', 'day', { id: 'day', assignedMemberIds: ['m-1', 'm-2'] });
  const empty = shiftOn('2031-03-03', 'night', { id: 'night', headcount: 2 });

  it('counts each member in total and per quota and says who completed', () => {
    const report = periodReport({
      rules: TEMPLATE,
      shifts: [evening, day, empty],
      members: [member('m-1'), member('m-2')],
      doneSwaps: [],
    });
    const [first, second] = report.rows;
    expect(first?.status.count).toBe(2);
    expect(first?.status.complete).toBe(true);
    expect(first?.status.byQuota.map((quota) => quota.count)).toEqual([1, 1, 0]);
    expect(second?.status.complete).toBe(false);
    expect(second?.status.missing).toEqual([
      { ruleId: 'total', deficit: 1 },
      { ruleId: 'q-evening-night', deficit: 1 },
    ]);
  });

  it('lists the shifts left empty with how many places are missing, by start', () => {
    const half = shiftOn('2031-03-01', 'evening', { id: 'half', headcount: 2 });
    const report = periodReport({
      rules: TEMPLATE,
      shifts: [empty, half, { ...half, id: 'full', assignedMemberIds: ['m-1'], headcount: 1 }],
      members: [],
      doneSwaps: [],
    });
    expect(report.emptyShifts).toEqual([
      { shiftId: 'half', date: '2031-03-01', missing: 2 },
      { shiftId: 'night', date: '2031-03-03', missing: 2 },
    ]);
  });

  it('shows a member who left only when they hold a shift in the period', () => {
    const report = periodReport({
      rules: TEMPLATE,
      shifts: [day],
      members: [member('m-2', { hasLeft: true }), member('m-3', { hasLeft: true })],
      doneSwaps: [],
    });
    expect(report.rows.map((row) => row.memberId)).toEqual(['m-2']);
  });

  it('counts exchanges on either side and only the giveaways a member gave', () => {
    const swaps: ReportSwap[] = [
      { type: 'exchange', fromMemberId: 'm-1', toMemberId: 'm-2' },
      { type: 'giveaway', fromMemberId: 'm-1', toMemberId: 'm-2' },
      { type: 'giveaway', fromMemberId: 'm-2', toMemberId: null },
    ];
    const report = periodReport({
      rules: TEMPLATE,
      shifts: [],
      members: [member('m-1'), member('m-2')],
      doneSwaps: swaps,
    });
    expect(report.rows.map((row) => [row.exchanges, row.giveaways])).toEqual([
      [1, 1],
      [1, 1],
    ]);
  });

  it('judges completion by the member override of that period', () => {
    const report = periodReport({
      rules: TEMPLATE,
      shifts: [day],
      members: [member('m-2', { override: { total: { min: 1, max: 1 }, quotas: {} } })],
      doneSwaps: [],
    });
    expect(report.rows[0]?.status.missing).toEqual([{ ruleId: 'q-evening-night', deficit: 1 }]);
  });
});

describe('rangeReport', () => {
  it('sums each member over the periods, quota by quota', () => {
    const first = periodReport({
      rules: TEMPLATE,
      shifts: [
        shiftOn('2031-03-01', 'day', { assignedMemberIds: ['m-1'] }),
        shiftOn('2031-03-02', 'night', { assignedMemberIds: ['m-1'] }),
      ],
      members: [member('m-1')],
      doneSwaps: [{ type: 'exchange', fromMemberId: 'm-1', toMemberId: 'm-9' }],
    });
    const second = periodReport({
      rules: { ...TEMPLATE, quotas: [] },
      shifts: [shiftOn('2031-03-09', 'day', { assignedMemberIds: ['m-1', 'm-2'] })],
      members: [member('m-2'), member('m-1')],
      doneSwaps: [{ type: 'giveaway', fromMemberId: 'm-2', toMemberId: 'm-1' }],
    });
    expect(rangeReport([first, second])).toEqual([
      {
        memberId: 'm-1',
        total: 3,
        byQuota: { 'q-day': 1, 'q-evening-night': 1, 'q-shabbat': 0 },
        periods: 2,
        completedPeriods: 1,
        exchanges: 1,
        giveaways: 0,
      },
      {
        memberId: 'm-2',
        total: 1,
        byQuota: {},
        periods: 1,
        completedPeriods: 0,
        exchanges: 0,
        giveaways: 1,
      },
    ]);
  });
});
