// Self-check: the isolation harness must notice rules that are too open. Each deliberately leaky rule set below
// repeats a classic mistake; it is loaded into its own demo project, the same table is walked, and the walk
// has to report the leak. With the real rules the walk reports nothing.
import { afterAll, describe, expect, it } from 'vitest';
import { createWorld, findLeaks, type World } from './harness.ts';

const ACCESS = `get(/databases/$(database)/documents/orgs/$(orgId)/access/$(request.auth.uid)).data`;
const rules = (body: string): string => `
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    ${body}
  }
}`;

const LEAKY: { mistake: string; project: string; rules: string; mustReport: string }[] = [
  {
    mistake: 'no membership check: any signed-in user reads members',
    project: 'demo-leak-no-membership',
    rules: rules(`match /orgs/{orgId}/members/{id} { allow read: if request.auth != null; }`),
    mustReport: 'members read by memberB',
  },
  {
    mistake: 'role without status: an admin who left still reads the audit log',
    project: 'demo-leak-role-only',
    rules: rules(
      `match /orgs/{orgId}/audit/{id} { allow read: if request.auth != null && ${ACCESS}.role == 'admin'; }`,
    ),
    mustReport: 'audit read by leftAdminA',
  },
  {
    mistake: 'one wildcard for the whole org: a member reads admin-only documents',
    project: 'demo-leak-wildcard',
    rules: rules(
      `match /orgs/{orgId}/{document=**} { allow read: if request.auth != null && ${ACCESS}.status == 'active'; }`,
    ),
    mustReport: 'audit read by memberA2',
  },
  {
    mistake: 'contacts follow the swap: phones of an open giveaway are readable by every member',
    project: 'demo-leak-contacts',
    rules: rules(
      `match /orgs/{orgId}/swaps/{swapId}/private/{id} {
        allow read: if request.auth != null && ${ACCESS}.status == 'active'
          && get(/databases/$(database)/documents/orgs/$(orgId)/swaps/$(swapId)).data.status == 'open';
      }`,
    ),
    mustReport: 'swaps/private/contacts of an open giveaway read by memberA2',
  },
  {
    mistake: 'an allow create: the client can write',
    project: 'demo-leak-create',
    rules: rules(
      `match /orgs/{orgId}/periods/{periodId}/preferences/{id} { allow create: if request.auth != null; }`,
    ),
    mustReport: 'preferences created by stranger',
  },
];

const worlds: World[] = [];

afterAll(async () => {
  await Promise.all(worlds.map((world) => world.env.cleanup()));
});

describe('the isolation harness', () => {
  it.each(LEAKY)('reports $mistake', async ({ project, rules: leakyRules, mustReport }) => {
    const world = await createWorld(leakyRules, project);
    worlds.push(world);
    expect(await findLeaks(world)).toContain(mustReport);
  });

  it('reports nothing for the real rules', async () => {
    const world = await createWorld();
    worlds.push(world);
    expect(await findLeaks(world)).toEqual([]);
  });
});
