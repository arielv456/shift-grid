// What an admin does to members, what the super-admin does, a user's own profile — and the
// checks every callable shares (lib/callable.ts). Runs with `npm run test:emulator`.
import { parseAccess, parseAudit, parseMember, parseMemberPrivate } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { createWorld, seedMember, seedOrg } from './world.ts';
import { world, org, useAdminOrg, asAdmin, categoryIds } from './admin-setup.ts';

useAdminOrg('admin');

describe('checks every callable shares', () => {
  it('refuses a caller who is not signed in, and a request without App Check', async () => {
    expect(await world.call('syncProfile', null)).toEqual({ ok: false, code: 'UNAUTHENTICATED' });
    expect(await world.call('syncProfile', org.admin, { hasAppCheck: false })).toEqual({
      ok: false,
      code: 'APP_CHECK',
    });
  });

  it('answers STALE_CLIENT to a client older than the minimum build', async () => {
    expect(await world.call('syncProfile', org.admin, { build: 0 })).toEqual({
      ok: false,
      code: 'STALE_CLIENT',
    });
  });

  it('refuses input that does not fit, without writing anything', async () => {
    const before = await world.db.collection(`orgs/${org.orgId}/members`).get();
    expect(await asAdmin('addMember', { displayName: '   ' })).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
    });
    expect(await asAdmin('addMember', { displayName: 'A', phone: 'call me' })).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
    });
    const after = await world.db.collection(`orgs/${org.orgId}/members`).get();
    expect(after.size).toBe(before.size);
  });

  it('returns the first answer for a repeated request and acts once', async () => {
    const first = await asAdmin('addMember', { displayName: 'Once only' }, 'repeat-add-member-1');
    const second = await asAdmin('addMember', { displayName: 'Once only' }, 'repeat-add-member-1');
    expect(second).toEqual(first);
    const found = await world.db
      .collection(`orgs/${org.orgId}/members`)
      .where('displayName', '==', 'Once only')
      .get();
    expect(found.size).toBe(1);
  });

  it('does not hand one caller the stored answer of another caller request ID', async () => {
    const other = await seedOrg(world, 'other-admin');
    await asAdmin('addMember', { displayName: 'Mine' }, 'shared-request-id-1');
    // The same ID in another org is a different record.
    expect(
      await world.call('addMember', other.admin, {
        orgId: other.orgId,
        input: { displayName: 'Theirs' },
        requestId: 'shared-request-id-1',
      }),
    ).toMatchObject({ ok: true });
  });

  it('stops a caller at the per-minute limit and lets them in again a minute later', async () => {
    const fast = await createWorld();
    const answers: unknown[] = [];
    // The test clock moves 13 s a call; 5 invites a minute is the limit of this callable's bucket.
    const hammered = await seedOrg(fast, 'hammer');
    for (let index = 0; index < 7; index += 1) {
      fast.advance(-13_000);
      const answer = await fast.call('createOrgInvite', hammered.admin, {
        orgId: hammered.orgId,
        input: { kind: 'org' },
      });
      answers.push(answer.ok ? 'ok' : answer.code);
    }
    expect(answers).toEqual(['ok', 'ok', 'ok', 'ok', 'ok', 'RATE_LIMITED', 'RATE_LIMITED']);
    fast.advance(61_000);
    expect(
      await fast.call('createOrgInvite', hammered.admin, {
        orgId: hammered.orgId,
        input: { kind: 'org' },
      }),
    ).toMatchObject({ ok: true });
    await fast.close();
  });
});

describe('members', () => {
  it('adds a no-login member as an active member with no account and a private document', async () => {
    const added = await asAdmin('addMember', { displayName: 'No login', phone: '050-000 0000' });
    if (!added.ok || !('memberId' in added)) throw new Error(JSON.stringify(added));
    const member = parseMember(
      (await world.db.doc(`orgs/${org.orgId}/members/${added.memberId}`).get()).data(),
    );
    expect(member).toMatchObject({ uid: null, status: 'active', role: 'member' });
    const priv = parseMemberPrivate(
      (await world.db.doc(`orgs/${org.orgId}/memberPrivate/${added.memberId}`).get()).data(),
    );
    expect(priv.phone).toBe('0500000000');
  });

  it('edits qualifications and restrictions, refusing IDs the org does not have', async () => {
    const member = await seedMember(world, org, 'edited');
    const qualification = await asAdmin('saveCatalogueItem', {
      type: 'qualifications',
      data: { name: 'Driving' },
    });
    if (!qualification.ok || !('id' in qualification)) throw new Error('setup');
    const night = (await categoryIds())['לילה'];
    expect(
      await asAdmin('updateMember', {
        memberId: member.memberId,
        qualificationIds: [qualification.id],
        restrictionCategoryIds: [night],
      }),
    ).toEqual({ ok: true });
    const priv = parseMemberPrivate(
      (await world.db.doc(`orgs/${org.orgId}/memberPrivate/${member.memberId}`).get()).data(),
    );
    expect(priv).toMatchObject({
      qualificationIds: [qualification.id],
      restrictionCategoryIds: [night],
    });
    // The audit names the changed fields, never their memberPrivate values.
    const log = await world.db
      .collection(`orgs/${org.orgId}/audit`)
      .where('memberIds', 'array-contains', member.memberId)
      .where('action', '==', 'member.update')
      .get();
    const entry = parseAudit(log.docs[0]?.data());
    expect(entry.params).toEqual({ fields: ['qualificationIds', 'restrictionCategoryIds'] });
    expect(JSON.stringify(entry)).not.toContain(night);
    expect(JSON.stringify(entry)).not.toContain(qualification.id);
    expect(
      await asAdmin('updateMember', { memberId: member.memberId, qualificationIds: ['nope'] }),
    ).toEqual({ ok: false, code: 'UNKNOWN_ID' });
  });

  it('changes a role in members, access and memberships together', async () => {
    const member = await seedMember(world, org, 'promoted');
    await asAdmin('updateMember', { memberId: member.memberId, role: 'admin' });
    const [doc, access, membership] = await world.db.getAll(
      world.db.doc(`orgs/${org.orgId}/members/${member.memberId}`),
      world.db.doc(`orgs/${org.orgId}/access/${member.who.uid}`),
      world.db.doc(`users/${member.who.uid}/memberships/${org.orgId}`),
    );
    expect([doc?.get('role'), access?.get('role'), membership?.get('role')]).toEqual([
      'admin',
      'admin',
      'admin',
    ]);
    // A demoted admin loses admin callables at once: the wrapper reads `access` on every call.
    await asAdmin('updateMember', { memberId: member.memberId, role: 'member' });
    expect(
      await world.call('addMember', member.who, {
        orgId: org.orgId,
        input: { displayName: 'Should not exist' },
      }),
    ).toEqual({ ok: false, code: 'NOT_ALLOWED' });
  });

  it('keeps the last admin: no demotion and no removal', async () => {
    const lonely = await seedOrg(world, 'last-admin');
    const call = (name: 'updateMember' | 'removeMember', input: object): Promise<unknown> =>
      world.call(name, lonely.admin, { orgId: lonely.orgId, input });
    expect(await call('updateMember', { memberId: lonely.adminMemberId, role: 'member' })).toEqual({
      ok: false,
      code: 'LAST_ADMIN',
    });
    expect(await call('removeMember', { memberId: lonely.adminMemberId, mode: 'remove' })).toEqual({
      ok: false,
      code: 'LAST_ADMIN',
    });
  });

  it('removing a member deletes contact details, keeps the name and shuts them out', async () => {
    const member = await seedMember(world, org, 'removed');
    await asAdmin('updateMember', { memberId: member.memberId, phone: '0500000001' });
    expect(await asAdmin('removeMember', { memberId: member.memberId, mode: 'remove' })).toEqual({
      ok: true,
    });
    const doc = parseMember(
      (await world.db.doc(`orgs/${org.orgId}/members/${member.memberId}`).get()).data(),
    );
    expect(doc).toMatchObject({ status: 'left', displayName: 'Test removed' });
    expect(doc.leftAt).not.toBeNull();
    const priv = parseMemberPrivate(
      (await world.db.doc(`orgs/${org.orgId}/memberPrivate/${member.memberId}`).get()).data(),
    );
    expect(priv).toMatchObject({ email: null, phone: null, notificationPrefs: {} });
    const access = parseAccess(
      (await world.db.doc(`orgs/${org.orgId}/access/${member.who.uid}`).get()).data(),
    );
    expect(access.status).toBe('left');
  });

  it('full deletion also replaces the name, and a returning member keeps the same member ID', async () => {
    const member = await seedMember(world, org, 'deleted');
    await asAdmin('removeMember', { memberId: member.memberId, mode: 'fullDeletion' });
    const doc = parseMember(
      (await world.db.doc(`orgs/${org.orgId}/members/${member.memberId}`).get()).data(),
    );
    expect(doc.displayName).toBe('חבר לשעבר');
    const link = await asAdmin('createOrgInvite', { kind: 'org' });
    if (!link.ok || !('token' in link)) throw new Error('setup');
    world.advance(25 * 60 * 60 * 1000);
    await world.call('redeemInvite', member.who, { input: { token: link.token } });
    const access = parseAccess(
      (await world.db.doc(`orgs/${org.orgId}/access/${member.who.uid}`).get()).data(),
    );
    expect(access).toMatchObject({ memberId: member.memberId, status: 'pending' });
  });
});

describe('super-admin', () => {
  it('lists orgs with a name, a status and counts of active members and join requests — nothing else', async () => {
    const listed = await world.call('listOrgs', world.superAdmin);
    if (!listed.ok || !('orgs' in listed)) throw new Error(JSON.stringify(listed));
    const mine = listed.orgs.find((item) => item.orgId === org.orgId);
    expect(mine && Object.keys(mine).sort()).toEqual([
      'activeMembers',
      'name',
      'orgId',
      'pendingJoins',
      'status',
    ]);
    expect(mine?.activeMembers).toBeGreaterThanOrEqual(1);
  });

  it('disabling an org shuts its admin out at once, and enabling lets them back in', async () => {
    const target = await seedOrg(world, 'disabled');
    const add = (): Promise<unknown> =>
      world.call('addMember', target.admin, {
        orgId: target.orgId,
        input: { displayName: 'Someone' },
      });
    expect(
      await world.call('setOrgStatus', world.superAdmin, {
        input: { orgId: target.orgId, status: 'disabled' },
      }),
    ).toEqual({ ok: true });
    expect(await add()).toEqual({ ok: false, code: 'NOT_ALLOWED' });
    await world.call('setOrgStatus', world.superAdmin, {
      input: { orgId: target.orgId, status: 'active' },
    });
    expect(await add()).toMatchObject({ ok: true });
    expect(
      await world.call('setOrgStatus', world.superAdmin, {
        input: { orgId: 'no-such-org', status: 'disabled' },
      }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
  });
});

describe('profile', () => {
  it('remembers the last org only when the caller is an active member of it', async () => {
    const other = await seedOrg(world, 'not-mine');
    const lastOrgId = async (): Promise<unknown> =>
      (await world.db.doc(`users/${org.admin.uid}`).get()).get('lastOrgId');

    await world.call('syncProfile', org.admin, { input: { lastOrgId: other.orgId } });
    expect(await lastOrgId()).toBeNull();
    await world.call('syncProfile', org.admin, { input: { lastOrgId: org.orgId } });
    expect(await lastOrgId()).toBe(org.orgId);
    // A later plain sync, or one naming someone else's org, keeps what was remembered.
    await world.call('syncProfile', org.admin, { input: {} });
    await world.call('syncProfile', org.admin, { input: { lastOrgId: other.orgId } });
    expect(await lastOrgId()).toBe(org.orgId);
  });
});
