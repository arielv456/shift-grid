// Required tests: joining, invites, and who may enter an org. Runs with `npm run test:emulator`.
import {
  parseAccess,
  parseInvite,
  parseMember,
  parseMembership,
  parseOrg,
} from '@shift-grid/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../../src/lib/tokens.ts';
import { createWorld, seedMember, seedOrg, type SeededOrg, type World } from './world.ts';

const DAY = 24 * 60 * 60 * 1000;
let world: World;
let org: SeededOrg;

beforeAll(async () => {
  world = await createWorld();
  org = await seedOrg(world, 'join');
});
afterAll(() => world.close());

async function orgLink(input: object = {}): Promise<{ token: string; inviteId: string }> {
  const invite = await world.call('createOrgInvite', org.admin, {
    orgId: org.orgId,
    input: { kind: 'org', ...input },
  });
  if (!invite.ok || !('token' in invite)) throw new Error(JSON.stringify(invite));
  return invite;
}

describe('creating an org', () => {
  it('starts from the suggested template: settings, four categories, rules on them, holidays', async () => {
    const snap = await world.db.doc(`orgs/${org.orgId}`).get();
    const created = parseOrg(snap.data());
    expect(created).toMatchObject({ status: 'active', timezone: 'Asia/Jerusalem' });
    expect(created.settings.selfCancelCutoffHours).toBeNull();
    const categories = await world.db.collection(`orgs/${org.orgId}/categories`).get();
    expect(categories.size).toBe(4);
    const ids = categories.docs.map((doc) => doc.id);
    const used = created.defaultRules.quotas.flatMap((quota) => quota.selector);
    expect(used.every((id) => ids.includes(id))).toBe(true);
    const holidays = await world.db.collection(`orgs/${org.orgId}/holidays`).get();
    expect(holidays.size).toBeGreaterThanOrEqual(28);
  });

  it('makes the invited first admin an active admin when the Google email matches', async () => {
    const access = await world.db.doc(`orgs/${org.orgId}/access/${org.admin.uid}`).get();
    expect(parseAccess(access.data())).toMatchObject({ role: 'admin', status: 'active' });
    const membership = await world.db.doc(`users/${org.admin.uid}/memberships/${org.orgId}`).get();
    expect(parseMembership(membership.data())).toMatchObject({
      role: 'admin',
      orgName: 'Org join',
    });
  });

  it('creates one org for one request, however often the request is repeated', async () => {
    const requestId = 'repeat-create-org-1';
    const input = { name: 'Repeated', firstAdminEmail: 'first@example.test' };
    const first = await world.call('createOrg', world.superAdmin, { input, requestId });
    const second = await world.call('createOrg', world.superAdmin, { input, requestId });
    expect(first).toMatchObject({ ok: true });
    expect(second).toMatchObject({ ok: true, inviteToken: null });
    expect(first.ok && second.ok && 'orgId' in first && 'orgId' in second && first.orgId).toBe(
      second.ok && 'orgId' in second ? second.orgId : '',
    );
  });

  it('turns a first-admin invite used with another email into a plain join request', async () => {
    const created = await world.call('createOrg', world.superAdmin, {
      input: { name: 'Mismatch', firstAdminEmail: 'expected@example.test' },
    });
    if (!created.ok || !('inviteToken' in created) || !created.inviteToken)
      throw new Error('setup');
    const other = world.user('not-the-invitee');
    const joined = await world.call('redeemInvite', other, {
      input: { token: created.inviteToken },
    });
    expect(joined).toMatchObject({ ok: true, status: 'pending' });
    const access = await world.db.doc(`orgs/${created.orgId}/access/${other.uid}`).get();
    expect(parseAccess(access.data())).toMatchObject({ role: 'member', status: 'pending' });
  });

  it('does not treat an unverified email as a match', async () => {
    const created = await world.call('createOrg', world.superAdmin, {
      input: { name: 'Unverified', firstAdminEmail: 'claimed@example.test' },
    });
    if (!created.ok || !('inviteToken' in created) || !created.inviteToken)
      throw new Error('setup');
    const claimer = world.user('claimer', { email: 'claimed@example.test', emailVerified: false });
    const joined = await world.call('redeemInvite', claimer, {
      input: { token: created.inviteToken },
    });
    expect(joined).toMatchObject({ ok: true, status: 'pending' });
  });
});

describe('the org join link', () => {
  it('stores only the hash of the token, with a lookup document keyed by it', async () => {
    const { token, inviteId } = await orgLink();
    expect(token).toMatch(/^v1_[A-Za-z0-9_-]{22}$/);
    const invite = parseInvite(
      (await world.db.doc(`orgs/${org.orgId}/invites/${inviteId}`).get()).data(),
    );
    expect(invite.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(invite)).not.toContain(token);
    expect(invite.expiresAt - invite.createdAt).toBe(14 * DAY);
    const lookup = await world.db.doc(`inviteTokens/${hashToken(token)}`).get();
    expect(lookup.data()).toMatchObject({ orgId: org.orgId, inviteId });
  });

  it('shows the org name to someone holding the link and makes them a pending member', async () => {
    const { token } = await orgLink();
    const who = world.user('joiner');
    expect(await world.call('previewInvite', who, { input: { token } })).toMatchObject({
      ok: true,
      orgName: 'Org join',
      kind: 'org',
      membership: null,
    });
    expect(await world.call('redeemInvite', who, { input: { token } })).toEqual({
      ok: true,
      orgId: org.orgId,
      status: 'pending',
    });
    // Asking again changes nothing and does not make a second member.
    expect(await world.call('redeemInvite', who, { input: { token } })).toMatchObject({
      status: 'pending',
    });
    const mine = await world.db
      .collection(`orgs/${org.orgId}/members`)
      .where('uid', '==', who.uid)
      .get();
    expect(mine.size).toBe(1);
  });

  it('approving makes the member active everywhere; declining deletes the pending record', async () => {
    const approved = await seedMember(world, org, 'approved');
    const access = await world.db.doc(`orgs/${org.orgId}/access/${approved.who.uid}`).get();
    expect(parseAccess(access.data()).status).toBe('active');
    const member = await world.db.doc(`orgs/${org.orgId}/members/${approved.memberId}`).get();
    expect(parseMember(member.data()).status).toBe('active');

    const declined = await seedMember(world, org, 'declined', false);
    const answer = await world.call('decideJoinRequest', org.admin, {
      orgId: org.orgId,
      input: { memberId: declined.memberId, decision: 'decline' },
    });
    expect(answer).toEqual({ ok: true });
    const paths = [
      `orgs/${org.orgId}/members/${declined.memberId}`,
      `orgs/${org.orgId}/memberPrivate/${declined.memberId}`,
      `orgs/${org.orgId}/access/${declined.who.uid}`,
      `users/${declined.who.uid}/memberships/${org.orgId}`,
    ];
    const snaps = await world.db.getAll(...paths.map((path) => world.db.doc(path)));
    expect(snaps.map((snap) => snap.exists)).toEqual([false, false, false, false]);
    // Deciding twice tells the second admin it was already decided.
    expect(
      await world.call('decideJoinRequest', org.admin, {
        orgId: org.orgId,
        input: { memberId: approved.memberId, decision: 'approve' },
      }),
    ).toEqual({ ok: false, code: 'NOT_PENDING' });
  });

  it('refuses an expired, a revoked, a full and an unknown link, each with its own code', async () => {
    const expired = await orgLink({ days: 1 });
    const revoked = await orgLink();
    const full = await orgLink({ maxUses: 1 });
    await world.call('revokeInvite', org.admin, {
      orgId: org.orgId,
      input: { inviteId: revoked.inviteId },
    });
    await world.call('redeemInvite', world.user('fills-it'), { input: { token: full.token } });
    world.advance(2 * DAY);
    const who = world.user('late');
    const code = async (token: string): Promise<unknown> => {
      const answer = await world.call('redeemInvite', who, { input: { token } });
      return answer.ok ? 'ok' : answer.code;
    };
    expect(await code(expired.token)).toBe('INVITE_EXPIRED');
    expect(await code(revoked.token)).toBe('INVITE_REVOKED');
    expect(await code(full.token)).toBe('INVITE_FULL');
    expect(await code('v1_AAAAAAAAAAAAAAAAAAAAAA')).toBe('INVITE_NOT_FOUND');
    expect(await world.call('previewInvite', who, { input: { token: expired.token } })).toEqual({
      ok: false,
      code: 'INVITE_EXPIRED',
    });
    expect(await world.call('redeemInvite', who, { input: { token: 'not-a-token' } })).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
    });
  });

  it('allows three join requests per user per org per day, then answers JOIN_LIMIT', async () => {
    const { token } = await orgLink();
    const who = world.user('insistent');
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const joined = await world.call('redeemInvite', who, { input: { token } });
      expect(joined).toMatchObject({ ok: true, status: 'pending' });
      const access = await world.db.doc(`orgs/${org.orgId}/access/${who.uid}`).get();
      await world.call('decideJoinRequest', org.admin, {
        orgId: org.orgId,
        input: { memberId: String(access.get('memberId')), decision: 'decline' },
      });
    }
    expect(await world.call('redeemInvite', who, { input: { token } })).toEqual({
      ok: false,
      code: 'JOIN_LIMIT',
    });
  });
});

describe('personal invites', () => {
  async function noLoginMember(label: string): Promise<string> {
    const added = await world.call('addMember', org.admin, {
      orgId: org.orgId,
      input: { displayName: `No login ${label}` },
    });
    if (!added.ok || !('memberId' in added)) throw new Error(JSON.stringify(added));
    return added.memberId;
  }
  async function personal(memberId: string, email: string): Promise<string> {
    const invite = await world.call('createOrgInvite', org.admin, {
      orgId: org.orgId,
      input: { kind: 'member', memberId, email },
    });
    if (!invite.ok || !('token' in invite)) throw new Error(JSON.stringify(invite));
    return invite.token;
  }

  it('links the no-login member to the account when the verified email matches, with no approval', async () => {
    const memberId = await noLoginMember('match');
    const who = world.user('invited');
    const token = await personal(memberId, ` ${(who.email ?? '').toUpperCase()} `);
    expect(await world.call('redeemInvite', who, { input: { token } })).toEqual({
      ok: true,
      orgId: org.orgId,
      status: 'active',
    });
    const member = parseMember(
      (await world.db.doc(`orgs/${org.orgId}/members/${memberId}`).get()).data(),
    );
    expect(member).toMatchObject({ uid: who.uid, status: 'active', displayName: 'No login match' });
    const access = await world.db.doc(`orgs/${org.orgId}/access/${who.uid}`).get();
    expect(parseAccess(access.data())).toMatchObject({ memberId, status: 'active' });
    // Single use: a second person with the same link gets nothing.
    const second = await world.call('redeemInvite', world.user('second'), { input: { token } });
    expect(second).toEqual({ ok: false, code: 'INVITE_FULL' });
  });

  it('falls back to an ordinary join request when the email does not match', async () => {
    const memberId = await noLoginMember('mismatch');
    const token = await personal(memberId, 'someone-else@example.test');
    const who = world.user('wrong-account');
    expect(await world.call('redeemInvite', who, { input: { token } })).toMatchObject({
      ok: true,
      status: 'pending',
    });
    const member = parseMember(
      (await world.db.doc(`orgs/${org.orgId}/members/${memberId}`).get()).data(),
    );
    expect(member.uid).toBeNull();
    const access = parseAccess(
      (await world.db.doc(`orgs/${org.orgId}/access/${who.uid}`).get()).data(),
    );
    expect(access.memberId).not.toBe(memberId);
  });

  it('refuses a personal invite for someone already in the org, and for a member who has an account', async () => {
    const existing = await seedMember(world, org, 'already-in');
    const memberId = await noLoginMember('for-existing');
    const token = await personal(memberId, existing.who.email ?? '');
    expect(await world.call('redeemInvite', existing.who, { input: { token } })).toEqual({
      ok: false,
      code: 'ALREADY_MEMBER',
    });
    const invite = await world.call('createOrgInvite', org.admin, {
      orgId: org.orgId,
      input: { kind: 'member', memberId: existing.memberId, email: 'x@example.test' },
    });
    expect(invite).toEqual({ ok: false, code: 'ALREADY_LINKED' });
  });
});
