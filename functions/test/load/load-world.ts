// The pick load run: requests sent the way the web app sends them (envelope,
// request ID, build number) straight into `Callable.run`, the path a deployed callable takes once the SDK
// has verified the ID token. Only ID-token verification is skipped; staging builds carry no App Check key.
// The clock is the harness's own, so a period in the future can be published and then picked in.
import { randomUUID } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { CLIENT_BUILD } from '@shift-grid/rules';
import { CALLABLES, type CallableName } from '../../src/callables.ts';
import type { CallRequest, Deps } from '../../src/lib/callable.ts';

/** An invented user: the uid can't belong to any Google account. */
export type Who = { uid: string; email: string; name: string };

export type CallOptions = { orgId?: string; input?: unknown; requestId?: string };

type Run<N extends CallableName> = Awaited<ReturnType<(typeof CALLABLES)[N]['run']>>;

/** Everything this run created outside its org, so cleanup deletes by ID and never by query. */
export type Created = { orgId: string | null; superUid: string; uids: string[] };

export type LoadWorld = {
  db: Firestore;
  runId: string;
  created: Created;
  user: (label: string) => Who;
  superAdmin: Who;
  setClock: (instant: number) => void;
  advance: (ms: number) => void;
  /** One request. `step` moves the clock past the tightest rate limit first (seeding only). */
  call: <N extends CallableName>(
    name: N,
    who: Who,
    options?: CallOptions,
    step?: boolean,
  ) => Promise<Run<N>>;
};

/** 5 invites a minute is the tightest limit. */
const STEP_MS = 13_000;

export async function createLoadWorld(
  db: Firestore,
  base: Omit<Deps, 'db' | 'now'>,
  start: number,
): Promise<LoadWorld> {
  const runId = randomUUID().slice(0, 8);
  let clock = start;
  const deps: Deps = { ...base, db, now: () => clock };
  const created: Created = { orgId: null, superUid: `load-super-${runId}`, uids: [] };
  const user = (label: string): Who => {
    const uid = `load-${label}-${runId}`;
    created.uids.push(uid);
    return { uid, email: `${uid}@example.invalid`, name: `Load ${label}` };
  };
  const superAdmin: Who = {
    uid: created.superUid,
    email: `${created.superUid}@example.invalid`,
    name: 'Load super',
  };
  created.uids.push(superAdmin.uid);
  await db.doc(`platformAdmins/${superAdmin.uid}`).set({ v: 1, addedAt: new Date(start) });

  const call: LoadWorld['call'] = (name, who, options = {}, step = true) => {
    if (step) clock += STEP_MS;
    const request: CallRequest = {
      auth: { uid: who.uid, token: { email: who.email, email_verified: true, name: who.name } },
      app: undefined,
      data: {
        build: CLIENT_BUILD,
        requestId: options.requestId ?? randomUUID(),
        ...(options.orgId === undefined ? {} : { orgId: options.orgId }),
        input: options.input ?? {},
      },
    };
    return CALLABLES[name].run(request, deps) as Promise<Run<typeof name>>;
  };

  return {
    db,
    runId,
    created,
    user,
    superAdmin,
    setClock: (instant) => {
      clock = instant;
    },
    advance: (ms) => {
      clock += ms;
    },
    call,
  };
}

/** Deletes what the run created, by recorded ID, and says what is left (expected: nothing). */
export async function cleanUp(
  db: Firestore,
  created: Created,
): Promise<{ superAdminLeft: boolean; orgLeft: number; usersLeft: number; failed: string[] }> {
  const failed: string[] = [];
  // Each step on its own, the super-admin entry first: one failure must not leave the rest behind.
  const step = async (name: string, run: () => Promise<unknown>): Promise<void> => {
    try {
      await run();
    } catch (error) {
      failed.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const superRef = db.doc(`platformAdmins/${created.superUid}`);
  await step('platformAdmins', () => superRef.delete());
  const { orgId } = created;
  if (orgId !== null) {
    const orgRef = db.doc(`orgs/${orgId}`);
    await step('inviteTokens', async () => {
      const invites = await orgRef.collection('invites').get();
      await Promise.all(
        invites.docs.map((invite) =>
          db.doc(`inviteTokens/${String(invite.get('tokenHash'))}`).delete(),
        ),
      );
    });
    await step('org', () => db.recursiveDelete(orgRef));
  }
  for (const uid of created.uids) {
    await step(`users/${uid}`, () => db.recursiveDelete(db.doc(`users/${uid}`)));
  }
  const superAdminLeft = (await superRef.get()).exists;
  const orgLeft = orgId === null ? 0 : (await db.doc(`orgs/${orgId}`).listCollections()).length;
  const userLeft = await Promise.all(
    created.uids.map(async (uid) => (await db.doc(`users/${uid}`).listCollections()).length),
  );
  return {
    superAdminLeft,
    orgLeft,
    usersLeft: userLeft.filter((count) => count > 0).length,
    failed,
  };
}
