import { describe, expect, it } from 'vitest';
import { parseAudit } from './audit.ts';
import { ruleSet } from './common.ts';
import {
  parseCalendarFeed,
  parseCalToken,
  parseDevice,
  parseMember,
  parseMemberPrivate,
  parseMembership,
  parseUser,
} from './member.ts';
import {
  inviteProblem,
  parseAccess,
  parseCategory,
  parseHoliday,
  parseInvite,
  parseOrg,
  parsePost,
  parseQualification,
  parseShiftType,
} from './org.ts';
import { parseDispatcherState, parseEmailDaily } from './platform.ts';
import { parseSwap, parseSwapContacts } from './swap.ts';
import { suggestedRules, suggestedSettings, TEMPLATE_CATEGORIES } from './template.ts';

const IDS = { day: 'c-day', evening: 'c-evening', night: 'c-night', shabbatHoliday: 'c-shabbat' };
const LABELS = { day: 'day', eveningOrNight: 'evening or night', shabbatHoliday: 'Shabbat' };
/** What both Firestore SDKs hand back for a stored instant. */
const stamp = (millis: number): { toMillis: () => number } => ({ toMillis: () => millis });

const ORG = {
  v: 1,
  orgId: 'org-1',
  name: 'Example org',
  timezone: 'Asia/Jerusalem',
  timezoneLocked: false,
  status: 'active',
  createdAt: stamp(1_000),
  terms: { member: 'guard', memberPlural: 'guards' },
  settings: suggestedSettings(),
  defaultRules: suggestedRules(IDS, LABELS),
};

describe('document schemas', () => {
  it('parses an org built from the suggested template and turns timestamps into milliseconds', () => {
    const org = parseOrg(ORG);
    expect(org.createdAt).toBe(1_000);
    expect(org.settings.selfCancelCutoffHours).toBeNull();
    expect(org.defaultRules.quotas.map((q) => q.id)).toEqual([
      'q-day',
      'q-evening-night',
      'q-shabbat-holiday',
    ]);
  });

  it('refuses a document of an unknown version, so old code never misreads a newer shape', () => {
    expect(() => parseOrg({ ...ORG, v: 2 })).toThrow();
    expect(() =>
      parseAccess({ v: 1, orgId: 'o', memberId: 'm', role: 'owner', status: 'active' }),
    ).toThrow();
  });

  it('refuses a time that is not HH:MM and a name that is empty or has a line break', () => {
    const settings = { ...suggestedSettings(), notifyQuiet: { from: '25:00', to: '07:00' } };
    expect(() => parseOrg({ ...ORG, settings })).toThrow();
    expect(() => parseOrg({ ...ORG, name: '   ' })).toThrow();
    expect(() => parseOrg({ ...ORG, name: 'two\nlines' })).toThrow();
  });

  it('parses the access index, members and the private member document', () => {
    expect(
      parseAccess({ v: 1, orgId: 'o', memberId: 'm', role: 'admin', status: 'pending' }),
    ).toMatchObject({ role: 'admin', status: 'pending' });
    const member = parseMember({
      v: 1,
      orgId: 'o',
      uid: null,
      displayName: ' Example name ',
      role: 'member',
      status: 'active',
      joinedAt: 5,
      leftAt: null,
      archived: false,
    });
    expect(member).toMatchObject({ uid: null, displayName: 'Example name', joinedAt: 5 });
    const priv = parseMemberPrivate({
      v: 1,
      orgId: 'o',
      email: null,
      phone: '+972500000000',
      qualificationIds: ['q1'],
      restrictionCategoryIds: [],
      notificationPrefs: { swaps: { push: true, email: false } },
    });
    expect(priv.notificationPrefs.swaps).toEqual({ push: true, email: false });
    expect(() => parseMemberPrivate({ ...priv, phone: 'call me' })).toThrow();
  });

  it('parses a user and a membership', () => {
    const user = parseUser({
      v: 1,
      displayName: 'Example name',
      email: 'someone@example.com',
      photoURL: null,
      createdAt: stamp(7),
      lastOrgId: null,
      theme: 'system',
      locale: 'he',
    });
    expect(user.createdAt).toBe(7);
    expect(
      parseMembership({ v: 1, memberId: 'm', role: 'member', status: 'active', orgName: 'Org' }),
    ).toMatchObject({ orgName: 'Org' });
  });

  it('parses the calendar link record and refuses anything but a SHA-256 hash', () => {
    const hash = 'a'.repeat(64);
    expect(parseCalendarFeed({ v: 1, tokenHash: hash, createdAt: stamp(9) }).createdAt).toBe(9);
    expect(() => parseCalendarFeed({ v: 1, tokenHash: 'v1_raw', createdAt: 9 })).toThrow();
  });

  it('parses the calendar token lookup and a device', () => {
    expect(parseCalToken({ v: 1, uid: 'u1', createdAt: stamp(3) })).toEqual({
      v: 1,
      uid: 'u1',
      createdAt: 3,
    });
    expect(() => parseCalToken({ v: 1, createdAt: 3 })).toThrow();
    const device = {
      v: 1,
      installationId: 'fid-abcdefgh',
      platform: 'ios',
      createdAt: stamp(1),
      lastSeenAt: stamp(2),
    };
    expect(parseDevice(device).lastSeenAt).toBe(2);
    expect(() => parseDevice({ ...device, platform: 'watch' })).toThrow();
    expect(() => parseDevice({ ...device, installationId: 'short' })).toThrow();
  });

  it('parses a swap: an exchange always names the other side, a giveaway may not yet', () => {
    const giveaway = {
      v: 1,
      orgId: 'o',
      periodId: 'p',
      type: 'giveaway',
      from: { memberId: 'm1', shiftId: 's1', assignmentId: 'a1' },
      to: null,
      takenBy: null,
      assignmentIds: ['a1'],
      status: 'open',
      createdAt: stamp(1),
      decidedAt: null,
      decidedBy: null,
      expiresAt: stamp(9),
      cancelReason: null,
    };
    expect(parseSwap(giveaway).expiresAt).toBe(9);
    expect(() => parseSwap({ ...giveaway, type: 'exchange' })).toThrow();
    const to = { memberId: 'm2', shiftId: 's2', assignmentId: 'a2' };
    expect(parseSwap({ ...giveaway, type: 'exchange', to }).to).toEqual(to);
    expect(() => parseSwap({ ...giveaway, status: 'accepted' })).toThrow();
    expect(parseSwapContacts({ v: 1, from: '+972501234567', to: null }).to).toBeNull();
    expect(() => parseSwapContacts({ v: 1, from: 'call me', to: null })).toThrow();
  });

  it('parses the dispatcher state, whose fields come one step at a time, and the email counter', () => {
    expect(parseDispatcherState({ v: 1 })).toEqual({ v: 1 });
    const state = { v: 1, holidaysMonth: '2031-04', remindersUntil: stamp(5), at: stamp(5) };
    expect(parseDispatcherState({ ...state, staffingHour: '2031-04-11T20' })).toEqual({
      v: 1,
      holidaysMonth: '2031-04',
      remindersUntil: 5,
      staffingHour: '2031-04-11T20',
    });
    expect(() => parseDispatcherState({ v: 1, holidaysMonth: 'April' })).toThrow();
    expect(parseEmailDaily({ v: 1, sent: 12 }).sent).toBe(12);
    expect(() => parseEmailDaily({ v: 1, sent: -1 })).toThrow();
  });

  it('parses the catalogue: category, qualification, post, shift type and holiday', () => {
    expect(
      parseCategory({
        v: 1,
        orgId: 'o',
        name: 'night',
        kind: 'time',
        order: 2,
        system: null,
        archivedAt: null,
      }).kind,
    ).toBe('time');
    expect(
      parseQualification({ v: 1, orgId: 'o', name: 'driver', archivedAt: stamp(9) }).archivedAt,
    ).toBe(9);
    expect(
      parsePost({ v: 1, orgId: 'o', name: 'gate', requiredQualificationIds: [], archivedAt: null })
        .name,
    ).toBe('gate');
    const type = {
      v: 1,
      orgId: 'o',
      name: 'night',
      postId: 'p',
      startLocal: '22:00',
      endLocal: '06:00',
      timeCategoryId: 'c-night',
      daysOfWeek: [0, 6],
      headcount: 2,
      archivedAt: null,
    };
    expect(parseShiftType(type).daysOfWeek).toEqual([0, 6]);
    expect(() => parseShiftType({ ...type, headcount: 0 })).toThrow();
    expect(() => parseShiftType({ ...type, daysOfWeek: [7] })).toThrow();
    expect(
      parseHoliday({
        v: 1,
        orgId: 'o',
        date: '2027-04-22',
        name: 'Pesach I',
        kind: 'chag',
        source: 'auto',
        enabled: true,
      }).date,
    ).toBe('2027-04-22');
  });

  it('parses an invite and says why one cannot be used: revoked, expired or full', () => {
    const invite = parseInvite({
      v: 1,
      orgId: 'o',
      tokenHash: 'hash',
      kind: 'org',
      memberId: null,
      email: null,
      role: 'member',
      createdBy: 'uid',
      createdAt: 0,
      expiresAt: 100,
      maxUses: 2,
      uses: 1,
      active: true,
    });
    expect(inviteProblem(invite, 50)).toBeNull();
    expect(inviteProblem(invite, 100)).toBe('expired');
    expect(inviteProblem({ ...invite, uses: 2 }, 50)).toBe('full');
    expect(inviteProblem({ ...invite, maxUses: null, uses: 900 }, 50)).toBeNull();
    expect(inviteProblem({ ...invite, active: false }, 50)).toBe('revoked');
  });

  it('accepts audit values that are IDs and numbers and refuses nested objects', () => {
    const entry = {
      v: 1,
      orgId: 'o',
      at: 1,
      actorUid: 'uid',
      actorMemberId: null,
      action: 'member.approve',
      memberIds: ['m'],
      params: { role: 'member', qualificationIds: ['q1'] },
    };
    expect(parseAudit(entry).action).toBe('member.approve');
    expect(() => parseAudit({ ...entry, params: { nested: { phone: '1' } } })).toThrow();
    expect(() => parseAudit({ ...entry, action: 'member.rename' })).toThrow();
  });

  it('accepts dates, times and time zones as audit values, and refuses anything with a space', () => {
    const entry = {
      v: 1,
      orgId: 'o',
      at: 1,
      actorUid: 'uid',
      actorMemberId: null,
      action: 'org.updateSettings',
      memberIds: [],
      params: {},
    };
    const values = {
      timezone: 'Asia/Jerusalem',
      'settings.shabbat.start': '16:00',
      date: '2026-12-03',
    };
    expect(parseAudit({ ...entry, before: values }).before).toEqual(values);
    expect(() => parseAudit({ ...entry, after: { displayName: 'Test Person' } })).toThrow();
    expect(() => parseAudit({ ...entry, params: { names: ['two words'] } })).toThrow();
  });
});

describe('suggested template', () => {
  it('gives rules that pass the rule-set schema and settings with no self-cancel value', () => {
    expect(() => ruleSet.parse(suggestedRules(IDS, LABELS))).not.toThrow();
    expect(suggestedSettings().selfCancelCutoffHours).toBeNull();
    expect(suggestedSettings().adminEmptyAlertsHours).toEqual([48, 24]);
  });

  it('lists three time categories and the Shabbat/holiday calendar category', () => {
    expect(TEMPLATE_CATEGORIES.map((c) => `${c.key}:${c.kind}`)).toEqual([
      'day:time',
      'evening:time',
      'night:time',
      'shabbatHoliday:calendar',
    ]);
  });
});
