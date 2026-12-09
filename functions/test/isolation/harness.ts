// Shared setup for the isolation tests. Seeds one world (org A, org B, a disabled copy of org A and one
// user per persona) with Security Rules switched off, then hands out a Firestore client per persona under
// the Rules being tested.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestContext,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, setDoc, type Firestore } from 'firebase/firestore';
import { ROWS } from './matrix-rows.ts';
import { mayRead, parentCollection, PERSONAS, type Ids, type Persona } from './matrix.ts';

export type World = {
  env: RulesTestEnvironment;
  ids: Ids;
  /** The same table, seeded again inside an org whose status is `disabled`; the A personas are its members. */
  disabledIds: Ids;
  /** A Firestore client that acts as the persona, under the Rules being tested. */
  as: (persona: Persona) => Firestore;
};

const REAL_RULES = readFileSync(new URL('../../../firestore.rules', import.meta.url), 'utf8');

/** rules-unit-testing hands out the compat instance; the modular API accepts it (documented usage). */
function firestoreOf(context: RulesTestContext): Firestore {
  return context.firestore() as unknown as Firestore;
}

function newIds(): Ids {
  const run = randomUUID().slice(0, 8);
  const uid = (name: string): string => `u-${name}-${run}`;
  return {
    orgA: `org-a-${run}`,
    orgB: `org-b-${run}`,
    memberA: 'm-a',
    memberA2: 'm-a2',
    memberLeft: 'm-left',
    memberPending: 'm-pending',
    uid: {
      stranger: uid('stranger'),
      forgedClaims: uid('forged-claims'),
      pendingA: uid('pending-a'),
      leftA: uid('left-a'),
      pendingAdminA: uid('pending-admin-a'),
      leftAdminA: uid('left-admin-a'),
      memberA: uid('member-a'),
      memberA2: uid('member-a2'),
      demotedAdminA: uid('demoted-admin-a'),
      adminA: uid('admin-a'),
      memberB: uid('member-b'),
      adminB: uid('admin-b'),
      adminBMemberA: uid('admin-b-member-a'),
      adminBLeftA: uid('admin-b-left-a'),
      superAdmin: uid('super'),
    },
  };
}

/** The access documents of one org: who is a member, with which role and status. */
function accessDocs(ids: Ids): [uid: string, memberId: string, role: string, status: string][] {
  return [
    [ids.uid.pendingA, ids.memberPending, 'member', 'pending'],
    [ids.uid.leftA, ids.memberLeft, 'member', 'left'],
    [ids.uid.pendingAdminA, 'm-pending-admin', 'admin', 'pending'],
    [ids.uid.leftAdminA, 'm-left-admin', 'admin', 'left'],
    [ids.uid.memberA2, ids.memberA2, 'member', 'active'],
    [ids.uid.demotedAdminA, 'm-demoted', 'member', 'active'],
    [ids.uid.adminA, 'm-admin', 'admin', 'active'],
    [ids.uid.adminBMemberA, 'm-b-admin-here', 'member', 'active'],
    [ids.uid.adminBLeftA, 'm-b-admin-left', 'member', 'left'],
  ];
}

async function seedOrg(db: Firestore, ids: Ids, orgStatus: string): Promise<void> {
  const orgRows = ROWS.filter((row) => row.inOrg);
  await Promise.all([
    ...orgRows.map((row) => setDoc(doc(db, row.path(ids)), row.data(ids))),
    ...accessDocs(ids).map(([uid, memberId, role, status]) =>
      setDoc(doc(db, `orgs/${ids.orgA}/access/${uid}`), { v: 1, memberId, role, status }),
    ),
    // The members document still says admin; only the access document decides.
    setDoc(doc(db, `orgs/${ids.orgA}/members/m-demoted`), { v: 1, role: 'admin' }),
  ]);
  // Written last so it wins over the table's own `orgs/{orgId}` row.
  await setDoc(doc(db, `orgs/${ids.orgA}`), { v: 1, status: orgStatus });
}

async function seed(db: Firestore, ids: Ids, disabledIds: Ids): Promise<void> {
  const access = (uid: string, memberId: string, role: string): Promise<void> =>
    setDoc(doc(db, `orgs/${ids.orgB}/access/${uid}`), { v: 1, memberId, role, status: 'active' });
  await Promise.all([
    ...ROWS.filter((row) => !row.inOrg).map((row) => setDoc(doc(db, row.path(ids)), row.data(ids))),
    seedOrg(db, ids, 'active'),
    seedOrg(db, disabledIds, 'disabled'),
    setDoc(doc(db, `orgs/${ids.orgB}`), { v: 1, status: 'active' }),
    access(ids.uid.memberB, 'm-b', 'member'),
    access(ids.uid.adminB, 'm-admin-b', 'admin'),
    access(ids.uid.adminBMemberA, 'm-admin-b2', 'admin'),
    access(ids.uid.adminBLeftA, 'm-admin-b3', 'admin'),
  ]);
}

/** Custom claims that would mean "admin" if any rule read claims; none may. */
const FORGED = { admin: true, role: 'admin', platformAdmin: true, status: 'active' };

/** Builds a seeded world. `rules` and `projectId` are overridden only by the harness's own self-check. */
export async function createWorld(
  rules = REAL_RULES,
  projectId = 'demo-shift-grid',
): Promise<World> {
  const env = await initializeTestEnvironment({ projectId, firestore: { rules } });
  const ids = newIds();
  const disabledIds = { ...ids, orgA: `${ids.orgA}-off` };
  await env.withSecurityRulesDisabled((context) => seed(firestoreOf(context), ids, disabledIds));
  return {
    env,
    ids,
    disabledIds,
    as: (persona) =>
      firestoreOf(
        persona === 'anon'
          ? env.unauthenticatedContext()
          : env.authenticatedContext(ids.uid[persona], persona === 'forgedClaims' ? FORGED : {}),
      ),
  };
}

/** Asserts that the operation is allowed or denied by the Security Rules. */
export async function expectAccess(operation: Promise<unknown>, allowed: boolean): Promise<void> {
  await (allowed ? assertSucceeds(operation) : assertFails(operation));
}

const succeeds = (operation: Promise<unknown>): Promise<boolean> =>
  operation.then(
    () => true,
    () => false,
  );

/**
 * Walks the whole table and returns every access the Rules grant that the table forbids: a read by a persona
 * outside the row's readers, or any create. Empty for correct Rules; the self-check feeds it leaky ones.
 */
export async function findLeaks(world: World): Promise<string[]> {
  const found: string[] = [];
  // One client per persona, one persona at a time: a client per table cell exhausts the worker's memory.
  for (const persona of PERSONAS) {
    const db = world.as(persona);
    const leaks = await Promise.all(
      ROWS.map(async (row) => {
        const path = row.path(world.ids);
        const cell: string[] = [];
        if (!mayRead(row.readers, persona) && (await succeeds(getDoc(doc(db, path))))) {
          cell.push(`${row.name} read by ${persona}`);
        }
        const fresh = doc(collection(db, parentCollection(path)));
        if (await succeeds(setDoc(fresh, { v: 1 }))) cell.push(`${row.name} created by ${persona}`);
        return cell;
      }),
    );
    found.push(...leaks.flat());
  }
  return found;
}
