// Isolation, the functions half: every callable × every kind of caller who must be refused.
// The Admin SDK bypasses Security Rules, so for a function the wrapper is the whole barrier: this
// table is to callables what matrix.ts is to read rules. A callable added to CALLABLES is walked here
// automatically; index.test.ts makes sure nothing is deployed that is not in CALLABLES.
import { CLIENT_BUILD } from '@shift-grid/rules';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CALLABLE_LIST, type CallableName } from '../../src/callables.ts';
import {
  createWorld,
  seedMember,
  seedOrg,
  type SeededOrg,
  type Who,
  type World,
} from '../callables/world.ts';

let world: World;
let orgA: SeededOrg;
let orgB: SeededOrg;
let disabled: SeededOrg;
/** Callers who are signed in but must not act in org A as an admin, nor on the platform. */
const outsiders: Record<string, Who> = {};

beforeAll(async () => {
  world = await createWorld();
  orgA = await seedOrg(world, 'iso-a');
  orgB = await seedOrg(world, 'iso-b');
  disabled = await seedOrg(world, 'iso-off');

  const pending = await seedMember(world, orgA, 'iso-pending', false);
  const left = await seedMember(world, orgA, 'iso-left');
  const plain = await seedMember(world, orgA, 'iso-plain');
  const demoted = await seedMember(world, orgA, 'iso-demoted');
  const asAdminA = (name: CallableName, input: object): Promise<unknown> =>
    world.call(name, orgA.admin, { orgId: orgA.orgId, input });
  await asAdminA('removeMember', { memberId: left.memberId, mode: 'remove' });
  await asAdminA('updateMember', { memberId: demoted.memberId, role: 'admin' });
  await asAdminA('updateMember', { memberId: demoted.memberId, role: 'member' });

  // Admins of org B who also have a place in org A that grants nothing there.
  const link = await world.call('createOrgInvite', orgA.admin, {
    orgId: orgA.orgId,
    input: { kind: 'org' },
  });
  if (!link.ok || !('token' in link)) throw new Error('setup: link');
  const adminBPlainInA = orgB.admin;
  const joined = await world.call('redeemInvite', adminBPlainInA, { input: { token: link.token } });
  if (!joined.ok) throw new Error('setup: join');
  const access = await world.db.doc(`orgs/${orgA.orgId}/access/${adminBPlainInA.uid}`).get();
  await asAdminA('decideJoinRequest', {
    memberId: String(access.get('memberId')),
    decision: 'approve',
  });

  const otherAdminB = await seedMember(world, orgB, 'iso-b-admin2');
  await world.call('updateMember', orgB.admin, {
    orgId: orgB.orgId,
    input: { memberId: otherAdminB.memberId, role: 'admin' },
  });
  const leftInA = await world.call('redeemInvite', otherAdminB.who, {
    input: { token: link.token },
  });
  if (!leftInA.ok) throw new Error('setup: join 2');
  const access2 = await world.db.doc(`orgs/${orgA.orgId}/access/${otherAdminB.who.uid}`).get();
  const member2 = String(access2.get('memberId'));
  await asAdminA('decideJoinRequest', { memberId: member2, decision: 'approve' });
  await asAdminA('removeMember', { memberId: member2, mode: 'remove' });

  await world.call('setOrgStatus', world.superAdmin, {
    input: { orgId: disabled.orgId, status: 'disabled' },
  });

  Object.assign(outsiders, {
    stranger: world.user('iso-stranger'),
    pendingA: pending.who,
    leftA: left.who,
    memberA: plain.who,
    demotedAdminA: demoted.who,
    adminB_plainMemberOfA: adminBPlainInA,
    adminB_leftA: otherAdminB.who,
  });
});
afterAll(() => world.close());

const memberCallables = CALLABLE_LIST.filter(([, callable]) => callable.kind === 'member');
const adminCallables = memberCallables.filter(([, callable]) => callable.role === 'admin');
/** Callables any active member of the org may use (picking, self-cancel). */
const plainCallables = memberCallables.filter(([, callable]) => callable.role !== 'admin');
/** Outsiders who are nevertheless active members of org A: they pass the plain callables' check. */
const ACTIVE_IN_A = ['memberA', 'demotedAdminA', 'adminB_plainMemberOfA'];
const platformCallables = CALLABLE_LIST.filter(([, callable]) => callable.kind === 'platformAdmin');
const userCallables = CALLABLE_LIST.filter(([, callable]) => callable.kind === 'user');

async function codeOf(name: CallableName, who: Who | null, orgId?: string): Promise<string> {
  const answer = await world.call(name, who, orgId === undefined ? {} : { orgId });
  return answer.ok ? 'ok' : answer.code;
}

async function auditCount(orgId: string): Promise<number> {
  return (await world.db.collection(`orgs/${orgId}/audit`).count().get()).data().count;
}

describe('callables × callers', () => {
  it('covers every callable: each one is for members, for any user, or for the super-admin', () => {
    expect(memberCallables.length + platformCallables.length + userCallables.length).toBe(
      CALLABLE_LIST.length,
    );
    expect(plainCallables.map(([name]) => name).sort()).toEqual([
      'answerExchange',
      'cancelMyShift',
      'cancelSwap',
      'giveUpTurn',
      'leaveOrg',
      'pickShift',
      'postGiveaway',
      'proposeExchange',
      'savePreference',
      'takeGiveaway',
      'updateMyProfile',
    ]);
  });

  it('refuses every callable to a caller who is not signed in', async () => {
    for (const [name] of CALLABLE_LIST) {
      expect(await codeOf(name, null, orgA.orgId)).toBe('UNAUTHENTICATED');
    }
  });

  it('refuses every admin callable of org A to everyone who is not an active admin of org A', async () => {
    const before = await auditCount(orgA.orgId);
    const wrong: string[] = [];
    const callers: [string, Who][] = [
      ...Object.entries(outsiders),
      ['adminOfAnotherOrg', (await seedOrg(world, 'iso-c')).admin],
      ['superAdmin', world.superAdmin],
    ];
    for (const [label, who] of callers) {
      for (const [name] of adminCallables) {
        const code = await codeOf(name, who, orgA.orgId);
        if (code !== 'NOT_ALLOWED') wrong.push(`${name} as ${label}: ${code}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(await auditCount(orgA.orgId)).toBe(before);
  });

  it('refuses the member callables of org A to everyone who is not an active member of org A', async () => {
    const wrong: string[] = [];
    const callers: [string, Who][] = [
      ...Object.entries(outsiders),
      ['adminOfAnotherOrg', (await seedOrg(world, 'iso-d')).admin],
      ['superAdmin', world.superAdmin],
      ['adminA', orgA.admin],
    ];
    for (const [label, who] of callers) {
      const expected =
        ACTIVE_IN_A.includes(label) || label === 'adminA' ? 'INVALID_INPUT' : 'NOT_ALLOWED';
      for (const [name] of plainCallables) {
        const code = await codeOf(name, who, orgA.orgId);
        if (code !== expected) wrong.push(`${name} as ${label}: ${code}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('gives nothing to a stranger whose token carries admin claims: roles never come from claims', async () => {
    const forged = world.user('iso-forged');
    const wrong: string[] = [];
    for (const [name, callable] of [...memberCallables, ...platformCallables]) {
      const answer = await callable.run(
        {
          auth: {
            uid: forged.uid,
            token: {
              email: forged.email ?? '',
              email_verified: true,
              ...{ admin: true, role: 'admin', platformAdmin: true, orgId: orgA.orgId },
            },
          },
          app: { appId: 'test' },
          data: {
            build: CLIENT_BUILD,
            requestId: `forged-${name}-0001`,
            orgId: orgA.orgId,
            input: {},
          },
        },
        { ...world.deps, now: () => world.deps.now() + 3_600_000 * (wrong.length + 1) },
      );
      const code = answer.ok ? 'ok' : answer.code;
      if (code !== 'NOT_ALLOWED') wrong.push(`${name}: ${code}`);
    }
    expect(wrong).toEqual([]);
  });

  it('refuses the admin of a disabled org in their own org', async () => {
    for (const [name] of memberCallables) {
      expect(await codeOf(name, disabled.admin, disabled.orgId)).toBe('NOT_ALLOWED');
    }
  });

  it('refuses the super-admin callables to everyone else, org admins included', async () => {
    const wrong: string[] = [];
    for (const [label, who] of [...Object.entries(outsiders), ['adminA', orgA.admin] as const]) {
      for (const [name] of platformCallables) {
        const code = await codeOf(name, who, orgA.orgId);
        if (code !== 'NOT_ALLOWED') wrong.push(`${name} as ${label}: ${code}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('lets the active admin of org A past the membership check on every admin callable', async () => {
    for (const [name] of memberCallables) {
      // Empty input: the answer is about the input, which shows the caller got that far.
      expect(['INVALID_INPUT', 'NOTHING_TO_SAVE']).toContain(
        await codeOf(name, orgA.admin, orgA.orgId),
      );
    }
  });

  it('keeps what a signed-in stranger can reach to their own profile and a token they hold', async () => {
    expect(userCallables.map(([name]) => name).sort()).toEqual([
      'createCalendarLink',
      'deleteMyAccount',
      'previewInvite',
      'redeemInvite',
      'registerDevice',
      'sendTestPush',
      'syncProfile',
      'unregisterDevice',
    ]);
    const stranger = outsiders.stranger ?? null;
    expect(await codeOf('syncProfile', stranger)).toBe('ok');
    // A device is written under the caller's own uid: the input names no user and no org.
    expect(await codeOf('registerDevice', stranger)).toBe('INVALID_INPUT');
    expect(await codeOf('unregisterDevice', stranger)).toBe('INVALID_INPUT');
    // A test notification goes to a device of the caller's own; the input names no user and no org.
    expect(await codeOf('sendTestPush', stranger)).toBe('INVALID_INPUT');
    // A calendar link is the caller's own: it takes no input and names no org.
    expect(await codeOf('createCalendarLink', stranger)).toBe('ok');
    // Deleting the account must be asked for in so many words: an empty call deletes nothing.
    expect(await codeOf('deleteMyAccount', stranger)).toBe('INVALID_INPUT');
    // Without a valid token the invite callables say nothing about any org.
    expect(await codeOf('previewInvite', stranger)).toBe('INVALID_INPUT');
    expect(await codeOf('redeemInvite', stranger)).toBe('INVALID_INPUT');
  });
});
