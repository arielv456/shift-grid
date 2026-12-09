// A member's own page, leaving and deleting an account and full deletion, then an
// admin's assignments once picking has ended. Runs with `npm run test:emulator`.
import { parseAudit, parseOutbox, parseShift } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { newRequestId, seedMember } from './world.ts';
import {
  at,
  world,
  org,
  other,
  periodId,
  asAdmin,
  shiftOn,
  shiftRef,
  member,
  assign,
  draftId,
  remind,
  oneOff,
  useAssignOrg,
} from './assign-setup.ts';

useAssignOrg('assign');

describe('reminders an admin cannot send', () => {
  it('refuses a draft period and a regular member', async () => {
    expect(await remind([member('free').memberId], org.admin, draftId)).toMatchObject({
      ok: false,
      code: 'NOT_PUBLISHED',
    });
    expect(await remind([member('free').memberId], member('free').who)).toMatchObject({
      ok: false,
      code: 'NOT_ALLOWED',
    });
  });
});

describe("a member's own page", () => {
  const nameIn = async (shiftId: string, memberId: string): Promise<string | undefined> =>
    parseShift((await shiftRef(shiftId).get()).data()).assignments.find(
      (item) => item.memberId === memberId,
    )?.displayName;

  it('saves the name, phone and notification choices, and renames the shifts ahead', async () => {
    const self = await seedMember(world, org, 'self-edit');
    const shiftId = await oneOff('2030-03-09', '14:00', '16:00');
    expect(await assign(shiftId, self.memberId)).toMatchObject({ ok: true });
    const answer = await world.call('updateMyProfile', self.who, {
      orgId: org.orgId,
      input: {
        displayName: 'שם חדש',
        phone: '050-000 0001',
        notificationPrefs: {
          turns: { push: false, email: true },
          myShifts: { push: false, email: false },
          admin: { push: false, email: false },
        },
      },
    });
    expect(answer).toMatchObject({ ok: true });
    expect(await nameIn(shiftId, self.memberId)).toBe('שם חדש');
    const priv = await world.db.doc(`orgs/${org.orgId}/memberPrivate/${self.memberId}`).get();
    expect(priv.get('phone')).toBe('0500000001');
    // Push for one's own shift stays on, and the admin group is not a member's to keep.
    expect(priv.get('notificationPrefs')).toEqual({
      turns: { push: false, email: true },
      myShifts: { push: true, email: false },
    });
    const audit = await world.db
      .collection(`orgs/${org.orgId}/audit`)
      .where('action', '==', 'member.update')
      .where('memberIds', 'array-contains', self.memberId)
      .get();
    const entry = parseAudit(audit.docs[0]?.data());
    expect(entry.params).toEqual({ fields: ['displayName', 'phone', 'notificationPrefs'] });
    expect(JSON.stringify(entry)).not.toContain('שם חדש');
  });

  it('refuses an empty change, and the same member in another org', async () => {
    const self = await seedMember(world, org, 'self-empty');
    const empty = await world.call('updateMyProfile', self.who, { orgId: org.orgId, input: {} });
    expect(empty).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    const elsewhere = await world.call('updateMyProfile', self.who, {
      orgId: other.orgId,
      input: { displayName: 'שם אחר' },
    });
    expect(elsewhere).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  });

  it("renames the shifts ahead when an admin changes a member's name", async () => {
    const renamed = await seedMember(world, org, 'admin-renamed');
    const shiftId = await oneOff('2030-03-09', '17:00', '19:00');
    expect(await assign(shiftId, renamed.memberId)).toMatchObject({ ok: true });
    await asAdmin('updateMember', { memberId: renamed.memberId, displayName: 'שם מעודכן' });
    expect(await nameIn(shiftId, renamed.memberId)).toBe('שם מעודכן');
  });

  it('lets a member leave: shifts ahead reopen, the admins are told, the log says so', async () => {
    const leaver = await seedMember(world, org, 'self-leave');
    const shiftId = await oneOff('2030-03-09', '20:00', '22:00');
    expect(await assign(shiftId, leaver.memberId)).toMatchObject({ ok: true });
    const unconfirmed = await world.call('leaveOrg', leaver.who, { orgId: org.orgId, input: {} });
    expect(unconfirmed).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    const answer = await world.call('leaveOrg', leaver.who, {
      orgId: org.orgId,
      input: { isConfirmed: true },
    });
    expect(answer).toMatchObject({ ok: true });
    expect(await nameIn(shiftId, leaver.memberId)).toBeUndefined();
    const access = await world.db.doc(`orgs/${org.orgId}/access/${leaver.who.uid}`).get();
    expect(access.get('status')).toBe('left');
    const notices = await world.db
      .collection(`orgs/${org.orgId}/outbox`)
      .where('template', '==', 'member.left')
      .get();
    expect(
      notices.docs
        .map((doc) => parseOutbox(doc.data()))
        .some((item) => {
          return item.params.memberId === leaver.memberId && item.params.removedShifts === 1;
        }),
    ).toBe(true);
    const audit = await world.db
      .collection(`orgs/${org.orgId}/audit`)
      .where('action', '==', 'member.leave')
      .where('memberIds', 'array-contains', leaver.memberId)
      .get();
    expect(parseAudit(audit.docs[0]?.data()).actorMemberId).toBe(leaver.memberId);
    // Once left, the member's own page refuses them.
    const after = await world.call('updateMyProfile', leaver.who, {
      orgId: org.orgId,
      input: { displayName: 'שוב' },
    });
    expect(after).toMatchObject({ ok: false, code: 'NOT_ALLOWED' });
  });

  it('keeps the last admin in the org', async () => {
    const answer = await world.call('leaveOrg', other.admin, {
      orgId: other.orgId,
      input: { isConfirmed: true },
    });
    expect(answer).toMatchObject({ ok: false, code: 'LAST_ADMIN' });
  });
});

describe('delete my account', () => {
  it('leaves every org with a full deletion, then removes the user and the sign-in', async () => {
    const leaving = await seedMember(world, org, 'deletes-account');
    const shiftId = await oneOff('2030-03-09', '10:00', '12:00');
    expect(await assign(shiftId, leaving.memberId)).toMatchObject({ ok: true });
    const userRef = world.db.doc(`users/${leaving.who.uid}`);
    await userRef.set({
      v: 1,
      displayName: 'x',
      email: '',
      photoURL: null,
      createdAt: new Date(0),
      lastOrgId: null,
      theme: 'system',
      locale: 'he',
    });
    await world.db
      .doc('calTokens/del-token-1')
      .set({ v: 1, uid: leaving.who.uid, createdAt: new Date(0) });
    await userRef
      .collection('calendarFeed')
      .doc('current')
      .set({ v: 1, tokenHash: 'del-token-1', createdAt: new Date(0) });

    const unconfirmed = await world.call('deleteMyAccount', leaving.who, { input: {} });
    expect(unconfirmed).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    const answer = await world.call('deleteMyAccount', leaving.who, {
      input: { isConfirmed: true },
    });
    expect(answer).toMatchObject({ ok: true });

    const stored = await world.db.doc(`orgs/${org.orgId}/members/${leaving.memberId}`).get();
    expect(stored.get('status')).toBe('left');
    expect(stored.get('displayName')).toBe('חבר לשעבר');
    // The shift was ahead, so it reopened rather than being renamed.
    const shift = parseShift((await shiftRef(shiftId).get()).data());
    expect(shift.assignments.some((item) => item.memberId === leaving.memberId)).toBe(false);
    const access = await world.db.doc(`orgs/${org.orgId}/access/${leaving.who.uid}`).get();
    expect(access.get('status')).toBe('left');
    expect((await userRef.get()).exists).toBe(false);
    expect((await userRef.collection('memberships').get()).size).toBe(0);
    expect((await userRef.collection('calendarFeed').get()).size).toBe(0);
    expect((await world.db.doc('calTokens/del-token-1').get()).exists).toBe(false);
    expect(world.deletedAuthUsers).toContain(leaving.who.uid);
  });

  it('withdraws a waiting first join request without a trace', async () => {
    const asking = await seedMember(world, org, 'deletes-pending', false);
    const answer = await world.call('deleteMyAccount', asking.who, {
      input: { isConfirmed: true },
    });
    expect(answer).toMatchObject({ ok: true });
    expect((await world.db.doc(`orgs/${org.orgId}/members/${asking.memberId}`).get()).exists).toBe(
      false,
    );
    expect((await world.db.doc(`orgs/${org.orgId}/access/${asking.who.uid}`).get()).exists).toBe(
      false,
    );
  });

  it('refuses the last admin of one org and leaves their other orgs untouched', async () => {
    // The only admin of `other` is also a plain member of `org`: neither org is left.
    const invite = await asAdmin('createOrgInvite', { kind: 'org' });
    const joined = await world.call('redeemInvite', other.admin, {
      input: { token: String(invite.token) },
    });
    expect(joined).toMatchObject({ ok: true });
    const inOrg = world.db.doc(`orgs/${org.orgId}/access/${other.admin.uid}`);
    await asAdmin('decideJoinRequest', {
      memberId: String((await inOrg.get()).get('memberId')),
      decision: 'approve',
    });
    const answer = await world.call('deleteMyAccount', other.admin, {
      input: { isConfirmed: true },
    });
    expect(answer).toMatchObject({ ok: false, code: 'LAST_ADMIN' });
    const access = await world.db.doc(`orgs/${other.orgId}/access/${other.admin.uid}`).get();
    expect(access.get('status')).toBe('active');
    expect((await inOrg.get()).get('status')).toBe('active');
    expect(world.deletedAuthUsers).not.toContain(other.admin.uid);
  });
});

describe('full deletion', () => {
  it('replaces the name in every assignment of the member, past shifts included', async () => {
    const leaver = await seedMember(world, org, 'erased');
    const shiftId = await oneOff('2030-03-07', '10:00', '12:00');
    expect(await assign(shiftId, leaver.memberId)).toMatchObject({ ok: true });
    // The shift has started, so the removal keeps it and only the name changes.
    world.advance(at('2030-03-07', '11:00') - world.deps.now());
    const prefs = world.db.doc(
      `orgs/${org.orgId}/periods/${periodId}/preferences/${leaver.memberId}`,
    );
    await prefs.set({ v: 1, orgId: org.orgId, byShift: {}, updatedAt: new Date(world.deps.now()) });
    // A shift of an archived period, beyond what a name change reaches: full deletion renames it.
    const stored0 = (await shiftRef(shiftId).get()).data() ?? {};
    const archivedShift = world.db.doc(`orgs/${org.orgId}/periods/old-archived/shifts/${shiftId}`);
    await archivedShift.set({ ...stored0, periodId: 'old-archived' });
    expect(
      await world.call('removeMember', org.admin, {
        orgId: org.orgId,
        input: { memberId: leaver.memberId, mode: 'fullDeletion' },
      }),
    ).toMatchObject({ ok: true });
    const shift = parseShift((await shiftRef(shiftId).get()).data());
    expect(shift.assignments.find((item) => item.memberId === leaver.memberId)?.displayName).toBe(
      'חבר לשעבר',
    );
    expect((await prefs.get()).exists).toBe(false);
    const archived = parseShift((await archivedShift.get()).data());
    expect(
      archived.assignments.find((item) => item.memberId === leaver.memberId)?.displayName,
    ).toBe('חבר לשעבר');
    const stored = await world.db.doc(`orgs/${org.orgId}/members/${leaver.memberId}`).get();
    expect(stored.get('displayName')).toBe('חבר לשעבר');
  });
});

describe('after picking ends', () => {
  // Last in the file: these move this file's period on with the clock. Only its status is set, as the
  // dispatcher would: the dispatcher itself moves every org's periods in the shared emulator.
  const moveTo = async (now: number, status: 'closed' | 'archived'): Promise<void> => {
    world.advance(now - world.deps.now());
    await world.db
      .doc(`orgs/${org.orgId}/periods/${periodId}`)
      .update({ status, closedAt: new Date(now), nextTransitionAt: null });
  };

  it('refuses a reason longer than the stored field', async () => {
    const answer = await assign(shiftOn('2030-03-05'), member('free').memberId, {
      accepted: [{ code: 'TOTAL_MAX' }],
      reason: 'x'.repeat(201),
    });
    expect(answer).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('lets an admin assign in a closed period, also to a shift that has started', async () => {
    const late = await seedMember(world, org, 'assign-late');
    await moveTo(at('2030-03-05', '23:00'), 'closed');
    expect((await world.db.doc(`orgs/${org.orgId}/periods/${periodId}`).get()).get('status')).toBe(
      'closed',
    );
    expect(await assign(shiftOn('2030-03-05'), late.memberId)).toMatchObject({ ok: true });
    expect(await remind([late.memberId])).toMatchObject({ ok: false, code: 'PERIOD_ENDED' });
  });

  it('refuses an archived period, but answers a repeat of an earlier assignment as before', async () => {
    const requestId = newRequestId();
    const first = await assign(shiftOn('2030-03-08'), member('free').memberId, { requestId });
    expect(first).toMatchObject({ ok: true });
    await moveTo(at('2030-03-10', '00:01'), 'archived');
    expect(await assign(shiftOn('2030-03-08'), member('free').memberId, { requestId })).toEqual(
      first,
    );
    expect(await assign(shiftOn('2030-03-09'), member('free').memberId)).toMatchObject({
      ok: false,
      code: 'PERIOD_ARCHIVED',
    });
    expect(await remind([member('free').memberId])).toMatchObject({
      ok: false,
      code: 'PERIOD_ENDED',
    });
  });
});
