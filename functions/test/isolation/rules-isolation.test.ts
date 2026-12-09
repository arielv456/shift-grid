// Every path of the access table × every persona, against the Security Rules on the emulator.
// Runs with `npm run test:emulator`. To open a read rule, add its row name to RULES_OPEN
// in matrix.ts: the same tests then require the allowed personas to succeed and everyone else to stay denied.
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  type Query,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorld, expectAccess, type World } from './harness.ts';
import { ROWS } from './matrix-rows.ts';
import {
  collectionGroups,
  isAllowed,
  mayList,
  mayRead,
  parentCollection,
  PERSONAS,
  unknownPaths,
  type Persona,
} from './matrix.ts';

let world: World;

beforeAll(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await world.env.cleanup();
});

describe.each(ROWS)('$name', (row) => {
  it.each(PERSONAS)('get by %s follows the access table', async (persona) => {
    const read = getDoc(doc(world.as(persona), row.path(world.ids)));
    await expectAccess(read, isAllowed(row, persona));
  });

  // A list is never wider than a get, and for an open row it is exactly what the table says.
  it.each(PERSONAS)('list by %s follows the access table', async (persona) => {
    expect(mayList(row, persona) && !isAllowed(row, persona)).toBe(false);
    const listing = getDocs(collection(world.as(persona), parentCollection(row.path(world.ids))));
    await expectAccess(listing, mayList(row, persona));
  });

  it.each(PERSONAS)(
    'update, delete and create by %s are denied (the client never writes)',
    async (persona) => {
      const db = world.as(persona);
      const existing = doc(db, row.path(world.ids));
      await expectAccess(setDoc(existing, { v: 1, changed: true }), false);
      await expectAccess(deleteDoc(existing), false);
      const fresh = doc(collection(db, parentCollection(row.path(world.ids))));
      await expectAccess(setDoc(fresh, { v: 1 }), false);
    },
  );
});

describe.each(ROWS.filter((row) => row.inOrg))('$name in a disabled org', (row) => {
  it.each(PERSONAS)('get and list by %s are denied', async (persona) => {
    const db = world.as(persona);
    const path = row.path(world.disabledIds);
    await expectAccess(getDoc(doc(db, path)), false);
    await expectAccess(getDocs(collection(db, parentCollection(path))), false);
  });
});

describe('the member list as a member reads it', () => {
  const everyone = (persona: Persona): Query =>
    query(
      collection(world.as(persona), `orgs/${world.ids.orgA}/members`),
      where('status', 'in', ['active', 'left']),
    );

  it('gives a member the active and former members, never a join request', async () => {
    const listed = await getDocs(everyone('memberA'));
    expect(listed.size).toBeGreaterThan(0);
    expect(listed.docs.map((item) => item.get('status') as string)).not.toContain('pending');
  });

  it.each(['pendingA', 'leftA', 'memberB', 'adminB', 'stranger'] as const)(
    'is denied to %s',
    async (persona) => {
      await expectAccess(getDocs(everyone(persona)), false);
    },
  );
});

describe('the periods list as a member reads it', () => {
  const published = (persona: Persona): Query =>
    query(
      collection(world.as(persona), `orgs/${world.ids.orgA}/periods`),
      where('status', 'in', ['scheduled', 'active', 'closed', 'archived']),
    );

  it('gives a member the published periods, never a draft', async () => {
    const listed = await getDocs(published('memberA'));
    expect(listed.size).toBe(4);
    expect(listed.docs.map((item) => item.get('status') as string)).not.toContain('draft');
  });

  it('does not let a member ask for drafts by name', async () => {
    const drafts = query(
      collection(world.as('memberA'), `orgs/${world.ids.orgA}/periods`),
      where('status', '==', 'draft'),
    );
    await expectAccess(getDocs(drafts), false);
  });

  it.each(['pendingA', 'leftA', 'memberB', 'adminB', 'stranger'] as const)(
    'is denied to %s',
    async (persona) => {
      await expectAccess(getDocs(published(persona)), false);
    },
  );
});

describe('the swaps as a member reads them', () => {
  const swaps = (persona: Persona, field: string, value: string): Query =>
    query(collection(world.as(persona), `orgs/${world.ids.orgA}/swaps`), where(field, '==', value));
  const openGiveaways = (persona: Persona): Query =>
    query(
      collection(world.as(persona), `orgs/${world.ids.orgA}/swaps`),
      where('type', '==', 'giveaway'),
      where('status', '==', 'open'),
    );
  const ids = (listed: { docs: { id: string }[] }): string[] =>
    listed.docs.map((item) => item.id).sort();

  it('gives a member the swaps they offered', async () => {
    const listed = await getDocs(swaps('memberA', 'from.memberId', world.ids.memberA));
    expect(ids(listed)).toEqual(['sw-cancelled', 'sw-exchange', 'sw-open', 'sw-taken']);
  });

  it('gives a member the exchanges offered to them and the giveaways they took', async () => {
    expect(ids(await getDocs(swaps('memberA', 'to.memberId', world.ids.memberA)))).toEqual([
      'sw-incoming',
    ]);
    expect(ids(await getDocs(swaps('memberA', 'takenBy', world.ids.memberA)))).toEqual([
      'sw-pending-take',
    ]);
  });

  it('gives every active member the open giveaways, and nothing else', async () => {
    expect(ids(await getDocs(openGiveaways('adminBMemberA')))).toEqual(['sw-open']);
  });

  it("does not let a member ask for another member's swaps", async () => {
    await expectAccess(getDocs(swaps('memberA', 'from.memberId', world.ids.memberA2)), false);
    await expectAccess(getDocs(swaps('memberA', 'status', 'open')), false);
  });

  it.each(['pendingA', 'leftA', 'memberB', 'adminB', 'stranger'] as const)(
    'gives %s no open giveaways',
    async (persona) => {
      await expectAccess(getDocs(openGiveaways(persona)), false);
    },
  );
});

describe('paths outside the table', () => {
  it.each(PERSONAS)('nothing outside the table can be read or written by %s', async (persona) => {
    const paths = unknownPaths(world.ids);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      const ref = doc(world.as(persona), path);
      await expectAccess(getDoc(ref), false);
      await expectAccess(setDoc(ref, { v: 1 }), false);
    }
  });
});

describe('cross-org queries', () => {
  it.each(PERSONAS)('every collection group is denied to %s', async (persona) => {
    const groups = collectionGroups(world.ids);
    expect(groups.length).toBeGreaterThan(20);
    await Promise.all(
      groups.map((group) =>
        expectAccess(getDocs(collectionGroup(world.as(persona), group)), false),
      ),
    );
  });
});

describe('the access table itself', () => {
  it('never lets an outsider read org data', () => {
    const outsiders: Persona[] = [
      'anon',
      'stranger',
      'forgedClaims',
      'adminBLeftA',
      'pendingA',
      'leftA',
      'pendingAdminA',
      'leftAdminA',
      'memberB',
      'adminB',
      'superAdmin',
    ];
    const leaks = ROWS.filter((row) => row.inOrg).flatMap((row) =>
      outsiders.filter((persona) => mayRead(row.readers, persona)).map(() => row.name),
    );
    expect(leaks).toEqual([]);
  });

  it('has unique row names, so RULES_OPEN cannot open two rows by accident', () => {
    const names = ROWS.map((row) => row.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
