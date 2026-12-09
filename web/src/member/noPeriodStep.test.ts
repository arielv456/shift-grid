import type { PeriodStatus } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { adminNextStep } from './noPeriodStep.ts';

const base = '/o/org-1';
const period = (id: string, status: PeriodStatus) => ({ id, data: { status, name: `Week ${id}` } });

describe('adminNextStep', () => {
  it('sends an org with no periods to the first-period guide', () => {
    expect(adminNextStep(base, [])).toEqual({ kind: 'first', to: '/o/org-1/admin/periods/start' });
  });

  it('sends an org with a draft to that draft', () => {
    const periods = [period('p-1', 'archived'), period('p-2', 'draft')];
    expect(adminNextStep(base, periods)).toEqual({
      kind: 'draft',
      to: '/o/org-1/admin/periods/p-2',
      periodName: 'Week p-2',
    });
  });

  it('sends an org with only past periods to the periods list', () => {
    expect(adminNextStep(base, [period('p-1', 'closed')])).toEqual({
      kind: 'list',
      to: '/o/org-1/admin/periods',
    });
  });

  it('falls back to the periods list when the periods could not be read', () => {
    expect(adminNextStep(base, null)).toEqual({ kind: 'list', to: '/o/org-1/admin/periods' });
  });
});
