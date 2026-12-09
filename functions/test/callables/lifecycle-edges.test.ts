// Orgs left without an admin, settings at the edges, IDs of another org and the last org a user entered
// Runs with `npm run test:emulator`.
import { parseAccess, parseMember } from '@shift-grid/rules';
import { describe, expect, it } from 'vitest';
import { newRequestId, seedMember, type Who, type World } from './world.ts';
import {
  world,
  org,
  other,
  useLifecycleOrgs,
  asAdmin,
  noLoginMember,
  lastAudit,
} from './lifecycle-setup.ts';

useLifecycleOrgs();

describe('an org without an admin', () => {
  it('gets a new first-admin invite from the super-admin, and the earlier one stops working', async () => {
    const intended = world.user('intended-admin');
    const created = await world.call('createOrg', world.superAdmin, {
      input: { name: 'Org orphan', firstAdminEmail: 'typo@example.test' },
    });
    if (!created.ok || !('inviteToken' in created) || created.inviteToken === null) {
      throw new Error('setup');
    }
    const again = await world.call('inviteFirstAdmin', world.superAdmin, {
      input: { orgId: created.orgId, firstAdminEmail: intended.email },
    });
    if (!again.ok || !('inviteToken' in again)) throw new Error(JSON.stringify(again));
    expect(
      await world.call('redeemInvite', intended, { input: { token: created.inviteToken } }),
    ).toEqual({ ok: false, code: 'INVITE_NOT_FOUND' });
    expect(
      await world.call('redeemInvite', intended, { input: { token: again.inviteToken } }),
    ).toMatchObject({ ok: true, status: 'active' });
    const access = await world.db.doc(`orgs/${created.orgId}/access/${intended.uid}`).get();
    expect(parseAccess(access.data())).toMatchObject({ role: 'admin', status: 'active' });
    expect(Object.keys(await lastAudit(created.orgId, 'invite.firstAdmin'))).not.toContain('email');
  });

  it('is refused for an org that has an admin, for an unknown org, and to anyone else', async () => {
    const input = { orgId: org.orgId, firstAdminEmail: 'second@example.test' };
    expect(await world.call('inviteFirstAdmin', world.superAdmin, { input })).toEqual({
      ok: false,
      code: 'HAS_ADMIN',
    });
    expect(
      await world.call('inviteFirstAdmin', world.superAdmin, {
        input: { ...input, orgId: 'no-such-org' },
      }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });
    expect(await world.call('inviteFirstAdmin', org.admin, { input })).toEqual({
      ok: false,
      code: 'NOT_ALLOWED',
    });
  });
});

describe('settings at the edges', () => {
  it('lets the self-cancel cutoff change but not go back to unset', async () => {
    const current = (await world.db.doc(`orgs/${org.orgId}`).get()).get('settings') as object;
    expect(
      await asAdmin('updateOrg', { settings: { ...current, selfCancelCutoffHours: 12 } }),
    ).toEqual({ ok: true });
    expect(
      await asAdmin('updateOrg', { settings: { ...current, selfCancelCutoffHours: null } }),
    ).toEqual({ ok: false, code: 'CUTOFF_REQUIRED' });
    expect(
      await asAdmin('updateOrg', { settings: { ...current, selfCancelCutoffHours: 6 } }),
    ).toEqual({ ok: true });
  });

  it('refuses a rule that names an archived category', async () => {
    const saved = await asAdmin('saveCatalogueItem', {
      type: 'categories',
      data: { name: 'Test short-lived', order: 9 },
    });
    if (!saved.ok || !('id' in saved)) throw new Error(JSON.stringify(saved));
    await asAdmin('archiveCatalogueItem', { type: 'categories', id: saved.id, archived: true });
    const rules = (await world.db.doc(`orgs/${org.orgId}`).get()).get('defaultRules') as {
      noConsecutive: unknown[];
    };
    expect(
      await asAdmin('updateOrg', {
        defaultRules: { ...rules, noConsecutive: [{ id: 'nc', selector: [saved.id] }] },
      }),
    ).toEqual({ ok: false, code: 'UNKNOWN_ID' });
  });

  it('renames the org in the lists of its members, but not for someone who left', async () => {
    const stays = await seedMember(world, org, 'rename-stays');
    const leaves = await seedMember(world, org, 'rename-leaves');
    await asAdmin('removeMember', { memberId: leaves.memberId, mode: 'remove' });
    expect(await asAdmin('updateOrg', { name: 'Org life renamed' })).toEqual({ ok: true });
    const nameFor = async (who: Who): Promise<unknown> =>
      (await world.db.doc(`users/${who.uid}/memberships/${org.orgId}`).get()).get('orgName');
    expect(await nameFor(stays.who)).toBe('Org life renamed');
    expect(await nameFor(leaves.who)).toBe('Org life');
  });
});

describe('IDs of another org', () => {
  it('are unknown to an admin acting in their own org', async () => {
    const theirs = await seedMember(world, other, 'theirs');
    const theirLink = await world.call('createOrgInvite', other.admin, {
      orgId: other.orgId,
      input: { kind: 'org' },
    });
    if (!theirLink.ok || !('inviteId' in theirLink)) throw new Error('setup');
    const theirCategory = (await world.db.collection(`orgs/${other.orgId}/categories`).get())
      .docs[0]?.id;
    const mine = await noLoginMember('mine');
    const code = async (name: Parameters<World['call']>[0], input: unknown): Promise<string> => {
      const answer = await asAdmin(name, input);
      return answer.ok ? 'ok' : answer.code;
    };

    expect(await code('updateMember', { memberId: theirs.memberId, displayName: 'Test x' })).toBe(
      'NOT_FOUND',
    );
    expect(await code('removeMember', { memberId: theirs.memberId, mode: 'remove' })).toBe(
      'NOT_FOUND',
    );
    expect(
      await code('decideJoinRequest', { memberId: theirs.memberId, decision: 'approve' }),
    ).toBe('NOT_PENDING');
    expect(
      await code('createOrgInvite', {
        kind: 'member',
        memberId: theirs.memberId,
        email: 'x@example.test',
      }),
    ).toBe('NOT_FOUND');
    expect(await code('revokeInvite', { inviteId: theirLink.inviteId })).toBe('NOT_FOUND');
    expect(
      await code('updateMember', { memberId: mine, restrictionCategoryIds: [theirCategory] }),
    ).toBe('UNKNOWN_ID');
    expect(
      await code('archiveCatalogueItem', { type: 'categories', id: theirCategory, archived: true }),
    ).toBe('NOT_FOUND');
    // Nothing of theirs changed.
    const still = await world.db.doc(`orgs/${other.orgId}/members/${theirs.memberId}`).get();
    expect(parseMember(still.data())).toMatchObject({
      status: 'active',
      displayName: 'Test theirs',
    });
  });

  it('does not hand a second admin of the same org the stored answer of the first', async () => {
    const second = await seedMember(world, org, 'second-admin');
    await asAdmin('updateMember', { memberId: second.memberId, role: 'admin' });
    const requestId = newRequestId();
    const input = { displayName: 'Test once' };
    const first = await world.call('addMember', org.admin, { orgId: org.orgId, input, requestId });
    expect(first.ok).toBe(true);
    expect(
      await world.call('addMember', second.who, { orgId: org.orgId, input, requestId }),
    ).toEqual({ ok: false, code: 'NOT_ALLOWED' });
  });
});

describe('the last org a user entered', () => {
  it('is recorded only for an org the caller is active in: not pending, not left, not unknown', async () => {
    const pending = await seedMember(world, org, 'last-pending', false);
    const left = await seedMember(world, org, 'last-left');
    await asAdmin('removeMember', { memberId: left.memberId, mode: 'remove' });
    const stranger = world.user('last-stranger');
    const lastOrgId = async (who: Who, orgId: string): Promise<unknown> => {
      const answer = await world.call('syncProfile', who, { input: { lastOrgId: orgId } });
      expect(answer.ok).toBe(true);
      return (await world.db.doc(`users/${who.uid}`).get()).get('lastOrgId');
    };
    expect(await lastOrgId(pending.who, org.orgId)).toBeNull();
    expect(await lastOrgId(left.who, org.orgId)).toBeNull();
    // A first sign-in that names an org creates the user document without it.
    expect(await lastOrgId(stranger, org.orgId)).toBeNull();
    expect(await lastOrgId(stranger, 'no-such-org')).toBeNull();
  });
});
