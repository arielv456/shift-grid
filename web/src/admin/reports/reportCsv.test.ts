import { CSV_BOM, type PeriodReport } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { periodReportCsv } from './reportCsv.ts';

const QUOTAS = [
  { id: 'q-day', label: 'יום' },
  { id: 'q-night', label: 'ערב/לילה' },
];

const row = (
  memberId: string,
  counts: [number, number],
  missing: { ruleId: string; deficit: number }[],
): PeriodReport['rows'][number] => ({
  memberId,
  exchanges: 1,
  giveaways: 0,
  status: {
    count: counts[0] + counts[1],
    byQuota: [
      { ruleId: 'q-day', count: counts[0], min: null, max: 1, met: true },
      { ruleId: 'q-night', count: counts[1], min: 1, max: null, met: counts[1] > 0 },
    ],
    missing,
    complete: missing.length === 0,
  },
});

describe('periodReportCsv (A07)', () => {
  it('writes the A07 columns in Hebrew, one row per member, with the status in words', () => {
    const report: PeriodReport = {
      rows: [
        row('m-1', [1, 1], []),
        row(
          'm-2',
          [1, 0],
          [
            { ruleId: 'total', deficit: 1 },
            { ruleId: 'q-night', deficit: 1 },
          ],
        ),
      ],
      emptyShifts: [],
    };
    const names = new Map([
      ['m-1', 'חבר א'],
      ['m-2', '=חבר ב'],
    ]);
    expect(periodReportCsv(report, names, QUOTAS).split('\r\n')).toEqual([
      `${CSV_BOM}חבר,"סה""כ",יום,ערב/לילה,החלפות,מסירות,מצב`,
      'חבר א,2,1,1,1,0,הושלם',
      `'=חבר ב,1,1,0,1,0,"חסר: סה""כ, ערב/לילה"`,
      '',
    ]);
  });

  it('names a member with no name left as a former member', () => {
    const report: PeriodReport = { rows: [row('m-9', [0, 1], [])], emptyShifts: [] };
    expect(periodReportCsv(report, new Map(), QUOTAS)).toContain('חבר לשעבר,1');
  });
});
