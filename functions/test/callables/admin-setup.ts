// Shared setup for the admin tests: one org with its first admin, seeded the real way. Each
// test file seeds its own org under its own label (the emulator is shared). The bindings below are set
// by `useAdminOrg` before the file's tests run.
import { afterAll, beforeAll } from 'vitest';
import { createWorld, seedOrg, type SeededOrg, type World } from './world.ts';

export let world: World;
export let org: SeededOrg;

/** Seeds the file's org before its tests, and closes the world after them. */
export function useAdminOrg(label: string): void {
  beforeAll(async () => {
    world = await createWorld();
    org = await seedOrg(world, label);
  });
  afterAll(() => world.close());
}

export const asAdmin = (
  name: Parameters<World['call']>[0],
  input: unknown,
  requestId?: string,
): ReturnType<World['call']> =>
  world.call(name, org.admin, {
    orgId: org.orgId,
    input,
    ...(requestId === undefined ? {} : { requestId }),
  });

export async function categoryIds(): Promise<Record<string, string>> {
  const snap = await world.db.collection(`orgs/${org.orgId}/categories`).get();
  return Object.fromEntries(snap.docs.map((doc) => [String(doc.get('name')), doc.id]));
}
