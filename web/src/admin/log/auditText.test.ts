import { AUDIT_ACTIONS, instantOf, type AuditEntry } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { actionLabel, auditLine } from './auditText.ts';

const TZ = 'Asia/Jerusalem';

const entry = (extra: Partial<AuditEntry>): AuditEntry => ({
  v: 1,
  orgId: 'org-1',
  at: instantOf('2030-12-02', '18:42', TZ),
  actorUid: 'uid-1',
  actorMemberId: 'm-admin',
  action: 'assignment.admin',
  memberIds: ['m-1'],
  params: {},
  ...extra,
});

describe('auditLine (A06)', () => {
  const names = new Map([
    ['m-admin', 'מנהל א'],
    ['m-1', 'חבר א'],
  ]);

  it('says who did what, when, and to whom, by name', () => {
    const line = auditLine(entry({}), names, TZ);
    expect(line.date).toBe('2030-12-02');
    expect(line.time).toBe('18:42');
    expect(line.actor).toBe('מנהל א');
    expect(line.action).toBe('שיבוץ ידני');
    expect(line.members).toEqual(['חבר א']);
    expect(line.isOverridden).toBe(false);
  });

  it('marks an assignment that bent a rule, and names the system and a deleted member', () => {
    const line = auditLine(
      entry({ actorMemberId: null, memberIds: ['m-gone'], params: { overriddenRules: ['REST'] } }),
      names,
      TZ,
    );
    expect(line.actor).toBe('המערכת');
    expect(line.members).toEqual(['חבר לשעבר']);
    expect(line.isOverridden).toBe(true);
  });

  it('has a label for every logged action', () => {
    for (const action of AUDIT_ACTIONS) expect(actionLabel(action)).not.toBe('');
  });
});
