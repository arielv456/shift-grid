// Members who come back, are refused or removed, and invites at their edges
// Runs with `npm run test:emulator`.
import { parseInvite, parseMemberPrivate } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { hashToken } from '../../src/lib/tokens.ts';
import { seedMember, seedOrg, type Who } from './world.ts';
import {
  DAY,
  world,
  org,
  useLifecycleOrgs,
  asAdmin,
  orgLink,
  noLoginMember,
  personal,
  memberDoc,
  accessOf,
  loggedMembers,
} from './lifecycle-setup.ts';

useLifecycleOrgs();

describe('a member who comes back', () => {
  it('gets a name again after a full deletion, and a declined request leaves the old record as left', async () => {
    const member = await seedMember(world, org, 'returns');
    await asAdmin('removeMember', { memberId: member.memberId, mode: 'fullDeletion' });
    expect(await memberDoc(member.memberId)).toMatchObject({ archived: true, status: 'left' });

    await world.call('redeemInvite', member.who, { input: { token: await orgLink() } });
    const waiting = await memberDoc(member.memberId);
    expect(waiting).toMatchObject({
      status: 'pending',
      archived: false,
      displayName: 'Test returns',
    });
    expect(waiting.leftAt).not.toBeNull();

    expect(
      await asAdmin('decideJoinRequest', { memberId: member.memberId, decision: 'decline' }),
    ).toEqual({ ok: true });
    expect(await memberDoc(member.memberId)).toMatchObject({ status: 'left' });
    expect((await accessOf(member.who)).status).toBe('left');
    const priv = parseMemberPrivate(
      (await world.db.doc(`orgs/${org.orgId}/memberPrivate/${member.memberId}`).get()).data(),
    );
    expect(priv.email).toBeNull();
  });

  it('is an ordinary active member again once approved', async () => {
    const member = await seedMember(world, org, 'returns-ok');
    await asAdmin('removeMember', { memberId: member.memberId, mode: 'remove' });
    await world.call('redeemInvite', member.who, { input: { token: await orgLink() } });
    await asAdmin('decideJoinRequest', { memberId: member.memberId, decision: 'approve' });
    expect(await memberDoc(member.memberId)).toMatchObject({ status: 'active', leftAt: null });
    expect(await accessOf(member.who)).toMatchObject({
      status: 'active',
      memberId: member.memberId,
    });
  });

  it('never uses a part of the email as the name when Google gives none', async () => {
    const who = world.user('nameless');
    const nameless: Who = {
      uid: who.uid,
      emailVerified: true,
      ...(who.email === undefined ? {} : { email: who.email }),
    };
    await world.call('redeemInvite', nameless, { input: { token: await orgLink() } });
    const access = await accessOf(who);
    expect((await memberDoc(access.memberId)).displayName).toBe('חבר חדש');
  });
});

describe('removing a member', () => {
  it('deletes their invites with the address each carried, and the token lookups', async () => {
    const memberId = await noLoginMember('invited');
    const token = await personal(memberId, 'invited-then-removed@example.test');
    expect(await asAdmin('removeMember', { memberId, mode: 'remove' })).toEqual({ ok: true });
    const invites = await world.db
      .collection(`orgs/${org.orgId}/invites`)
      .where('memberId', '==', memberId)
      .get();
    expect(invites.size).toBe(0);
    expect((await world.db.doc(`inviteTokens/${hashToken(token)}`).get()).exists).toBe(false);
    expect(await world.call('redeemInvite', world.user('late'), { input: { token } })).toEqual({
      ok: false,
      code: 'INVITE_NOT_FOUND',
    });
  });

  it('logs a removal and a full deletion as actions of their own', async () => {
    const removed = await noLoginMember('log-remove');
    const deleted = await noLoginMember('log-delete');
    await asAdmin('removeMember', { memberId: removed, mode: 'remove' });
    await asAdmin('removeMember', { memberId: deleted, mode: 'fullDeletion' });
    expect(await loggedMembers('member.remove')).toContain(removed);
    expect(await loggedMembers('member.fullDelete')).toContain(deleted);
    expect(await loggedMembers('member.update')).not.toContain(removed);
  });

  it('does not let a member without an account become an admin', async () => {
    const memberId = await noLoginMember('no-admin');
    expect(await asAdmin('updateMember', { memberId, role: 'admin' })).toEqual({
      ok: false,
      code: 'NO_ACCOUNT',
    });
    expect((await memberDoc(memberId)).role).toBe('member');
  });
});

describe('invites at the edges', () => {
  it('answers a repeat of the call that linked a personal invite with the same success', async () => {
    const who = world.user('linked-twice');
    const token = await personal(await noLoginMember('linked-twice'), String(who.email));
    const first = await world.call('redeemInvite', who, { input: { token } });
    expect(first).toMatchObject({ ok: true, status: 'active' });
    expect(await world.call('redeemInvite', who, { input: { token } })).toEqual(first);
  });

  it('drops the address from a personal invite once it is used', async () => {
    const who = world.user('spent');
    const token = await personal(await noLoginMember('spent'), String(who.email));
    await world.call('redeemInvite', who, { input: { token } });
    const lookup = await world.db.doc(`inviteTokens/${hashToken(token)}`).get();
    const invite = parseInvite(
      (
        await world.db.doc(`orgs/${org.orgId}/invites/${String(lookup.get('inviteId'))}`).get()
      ).data(),
    );
    expect(invite).toMatchObject({ uses: 1, email: null });
  });

  it('keeps telling the truth about a dead link, however often it is tried', async () => {
    const created = await asAdmin('createOrgInvite', { kind: 'org', days: 1 });
    if (!created.ok || !('token' in created)) throw new Error('setup');
    world.advance(2 * DAY);
    const who = world.user('taps');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await world.call('redeemInvite', who, { input: { token: created.token } })).toEqual({
        ok: false,
        code: 'INVITE_EXPIRED',
      });
    }
  });

  it('does not count an invitee using their own invite against the daily join limit', async () => {
    const who = world.user('own-invite');
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const memberId = await noLoginMember(`own-${String(attempt)}`);
      const token = await personal(memberId, String(who.email));
      const answer = await world.call('redeemInvite', who, { input: { token } });
      // The first links; later ones find the caller already in the org — none is a JOIN_LIMIT.
      expect(answer.ok ? 'ok' : answer.code).toBe(attempt === 0 ? 'ok' : 'ALREADY_MEMBER');
    }
  });

  it('stops new requests when 20 are already waiting in the org within the hour', async () => {
    const crowded = await seedOrg(world, 'crowded');
    const link = await world.call('createOrgInvite', crowded.admin, {
      orgId: crowded.orgId,
      input: { kind: 'org' },
    });
    if (!link.ok || !('token' in link)) throw new Error('setup');
    const batch = world.db.batch();
    for (let index = 0; index < 20; index += 1) {
      batch.set(world.db.doc(`orgs/${crowded.orgId}/members/waiting-${String(index)}`), {
        v: 1,
        orgId: crowded.orgId,
        uid: `u-waiting-${String(index)}`,
        displayName: `Test waiting ${String(index)}`,
        role: 'member',
        status: 'pending',
        joinedAt: new Date(world.deps.now()),
        leftAt: null,
        archived: false,
      });
    }
    await batch.commit();
    expect(
      await world.call('redeemInvite', world.user('one-too-many'), {
        input: { token: link.token },
      }),
    ).toEqual({ ok: false, code: 'JOIN_LIMIT' });
  });

  it('shows nothing of a disabled org to someone holding its link', async () => {
    const off = await seedOrg(world, 'life-off');
    const link = await world.call('createOrgInvite', off.admin, {
      orgId: off.orgId,
      input: { kind: 'org' },
    });
    if (!link.ok || !('token' in link)) throw new Error('setup');
    await world.call('setOrgStatus', world.superAdmin, {
      input: { orgId: off.orgId, status: 'disabled' },
    });
    const who = world.user('finds-it-off');
    const input = { token: link.token };
    const dead = { ok: false, code: 'INVITE_NOT_FOUND' };
    expect(await world.call('previewInvite', who, { input })).toEqual(dead);
    expect(await world.call('redeemInvite', who, { input })).toEqual(dead);
    expect((await world.db.doc(`orgs/${off.orgId}/access/${who.uid}`).get()).exists).toBe(false);
  });

  it('tells a pending or former member nothing about the org through a dead link', async () => {
    const pending = await seedMember(world, org, 'peeks-pending', false);
    const left = await seedMember(world, org, 'peeks-left');
    await asAdmin('removeMember', { memberId: left.memberId, mode: 'remove' });
    const created = await asAdmin('createOrgInvite', { kind: 'org' });
    if (!created.ok || !('token' in created)) throw new Error('setup');
    await asAdmin('revokeInvite', { inviteId: created.inviteId });
    const input = { token: created.token };
    // Someone waiting is told they are waiting; someone who left gets the dead-link code and no name.
    expect(await world.call('previewInvite', pending.who, { input })).toMatchObject({
      ok: true,
      membership: 'pending',
    });
    expect(await world.call('previewInvite', left.who, { input })).toEqual({
      ok: false,
      code: 'INVITE_REVOKED',
    });
  });
});
