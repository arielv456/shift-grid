// Shared setup for the member lifecycle tests: an org and a second org, each
// with its first admin, and helpers that call as the first org's admin and read what was stored. The
// bindings below are set by `useLifecycleOrgs` before the file's tests run.
import { parseAccess, parseMember } from '@shift-grid/rules';
import { afterAll, beforeAll } from 'vitest';
import { createWorld, seedOrg, type SeededOrg, type Who, type World } from './world.ts';

export const DAY = 24 * 60 * 60 * 1000;
export let world: World;
export let org: SeededOrg;
export let other: SeededOrg;

/** Seeds both orgs before the file's tests, and closes the world after them. */
export function useLifecycleOrgs(): void {
  beforeAll(async () => {
    world = await createWorld();
    org = await seedOrg(world, 'life');
    other = await seedOrg(world, 'life-other');
  });
  afterAll(() => world.close());
}

export const asAdmin = (
  name: Parameters<World['call']>[0],
  input: unknown,
): ReturnType<World['call']> => world.call(name, org.admin, { orgId: org.orgId, input });

export async function orgLink(): Promise<string> {
  const invite = await asAdmin('createOrgInvite', { kind: 'org' });
  if (!invite.ok || !('token' in invite)) throw new Error(JSON.stringify(invite));
  return invite.token;
}
export async function noLoginMember(label: string): Promise<string> {
  const added = await asAdmin('addMember', { displayName: `No login ${label}` });
  if (!added.ok || !('memberId' in added)) throw new Error(JSON.stringify(added));
  return added.memberId;
}
export async function personal(memberId: string, email: string): Promise<string> {
  const invite = await asAdmin('createOrgInvite', { kind: 'member', memberId, email });
  if (!invite.ok || !('token' in invite)) throw new Error(JSON.stringify(invite));
  return invite.token;
}
export const memberDoc = async (memberId: string): Promise<ReturnType<typeof parseMember>> =>
  parseMember((await world.db.doc(`orgs/${org.orgId}/members/${memberId}`).get()).data());
export const accessOf = async (who: Who): Promise<ReturnType<typeof parseAccess>> =>
  parseAccess((await world.db.doc(`orgs/${org.orgId}/access/${who.uid}`).get()).data());
export async function lastAudit(orgId: string, action: string): Promise<Record<string, unknown>> {
  const log = await world.db.collection(`orgs/${orgId}/audit`).where('action', '==', action).get();
  const entry = log.docs.at(-1)?.data();
  if (!entry) throw new Error(`no ${action} entry`);
  return entry;
}

/** The members named by every entry of one action in the org's log. */
export async function loggedMembers(action: string): Promise<unknown[]> {
  const log = await world.db
    .collection(`orgs/${org.orgId}/audit`)
    .where('action', '==', action)
    .get();
  return log.docs.flatMap((entry) => entry.get('memberIds') as unknown[]);
}
