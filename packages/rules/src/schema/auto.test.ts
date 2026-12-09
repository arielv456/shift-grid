import { describe, expect, it } from 'vitest';
import { parseDraft, parsePreferences } from './auto.ts';

const DRAFT = {
  v: 1,
  orgId: 'org-a',
  createdBy: 'm-admin',
  createdAt: { toMillis: () => 1000 },
  scope: 'all',
  status: 'draft',
  optimal: true,
  assignments: [{ shiftId: 's-1', memberId: 'm-1' }],
  unassigned: [{ shiftId: 's-2', places: 1, reasons: [{ code: 'REST', count: 3 }] }],
  incomplete: [{ memberId: 'm-2', missing: [{ ruleId: 'total', deficit: 1 }] }],
  publishedMemberIds: [],
  skipped: [],
  publishedAt: null,
};

describe('auto-assign documents', () => {
  it("reads a member's marks and refuses a mark that is not one of the three", () => {
    const stored = {
      v: 1,
      orgId: 'org-a',
      byShift: { 's-1': 'prefer', 's-2': 'cannot' },
      updatedAt: 5,
    };
    expect(parsePreferences(stored).byShift).toEqual({ 's-1': 'prefer', 's-2': 'cannot' });
    expect(() => parsePreferences({ ...stored, byShift: { 's-1': 'maybe' } })).toThrow();
  });

  it('reads a draft with its reasons, and one being published with what it skipped', () => {
    expect(parseDraft(DRAFT)).toMatchObject({ createdAt: 1000, optimal: true });
    const publishing = {
      ...DRAFT,
      status: 'publishing',
      publishedMemberIds: ['m-1'],
      skipped: [{ shiftId: 's-3', memberId: 'm-3', code: 'QUOTA_MAX', ruleId: 'q-day' }],
      publishedAt: { toMillis: () => 2000 },
    };
    expect(parseDraft(publishing)).toMatchObject({ status: 'publishing', publishedAt: 2000 });
  });

  it('refuses an unknown reason code or status', () => {
    expect(() =>
      parseDraft({
        ...DRAFT,
        unassigned: [{ shiftId: 's-2', places: 1, reasons: [{ code: 'NOPE', count: 1 }] }],
      }),
    ).toThrow();
    expect(() => parseDraft({ ...DRAFT, status: 'kept' })).toThrow();
  });
});
