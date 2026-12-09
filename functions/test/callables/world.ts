// Shared setup for the callable tests: the Admin SDK against the Firestore emulator, a clock the test owns,
// and `call`, which sends a request the way the web app does (envelope, request ID, build number).
// Callables run through `Callable.run`, the same path a deployed function takes after the SDK has verified
// the ID token — so every check of lib/callable.ts is exercised, with no Functions emulator needed.
import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { CLIENT_BUILD, MIN_CLIENT_BUILD } from '@shift-grid/rules';
import { CALLABLES, type CallableName } from '../../src/callables.ts';
import type { CallRequest, Deps } from '../../src/lib/callable.ts';
import type { PushMessage } from '../../src/notify/channels.ts';
import { fakeMail } from '../fake-mail.ts';

export type Who = { uid: string; email?: string; emailVerified?: boolean; name?: string };

export type CallOptions = {
  orgId?: string;
  input?: unknown;
  requestId?: string;
  build?: number;
  /** False = the request carries no App Check token. */
  hasAppCheck?: boolean;
};

type Run<N extends CallableName> = Awaited<ReturnType<(typeof CALLABLES)[N]['run']>>;

export type World = {
  db: Firestore;
  deps: Deps;
  /** Moves the test clock forward. */
  advance: (ms: number) => void;
  /** The uids whose sign-in `deleteMyAccount` removed (the emulator's Auth is not used here). */
  deletedAuthUsers: string[];
  /** The pushes callables sent through `deps.sendPush` (the default fake answers `sent`). */
  sentPushes: PushMessage[];
  /** A fresh signed-in user; the email is Google-verified unless said otherwise. */
  user: (label: string, overrides?: Partial<Who>) => Who;
  superAdmin: Who;
  call: <N extends CallableName>(
    name: N,
    who: Who | null,
    options?: CallOptions,
  ) => Promise<Run<N>>;
  close: () => Promise<void>;
};

const START = Date.UTC(2026, 11, 3, 10);
/** Each call moves the clock past the tightest limit (5 invites a minute), so only a test that sets out to hit a limit does. */
const STEP_MS = 13_000;

export function newRequestId(): string {
  return randomUUID();
}

export async function createWorld(overrides: Partial<Deps> = {}): Promise<World> {
  const run = randomUUID().slice(0, 8);
  const app = initializeApp({ projectId: 'demo-shift-grid' }, `callables-${run}`);
  const db = getFirestore(app);
  let clock = START;
  const deletedAuthUsers: string[] = [];
  const sentPushes: PushMessage[] = [];
  const deps: Deps = {
    db,
    now: () => clock,
    enforceAppCheck: true,
    minClientBuild: MIN_CLIENT_BUILD,
    deleteAuthUser: (uid) => {
      deletedAuthUsers.push(uid);
      return Promise.resolve();
    },
    sendPush: (messages) => {
      sentPushes.push(...messages);
      return Promise.resolve(messages.map(() => 'sent' as const));
    },
    wait: () => Promise.resolve(),
    mail: fakeMail(),
    ...overrides,
  };
  const user: World['user'] = (label, extra = {}) => ({
    uid: `u-${label}-${run}`,
    email: `${label}-${run}@example.test`,
    emailVerified: true,
    name: `Test ${label}`,
    ...extra,
  });
  const superAdmin = user('super');
  await db.doc(`platformAdmins/${superAdmin.uid}`).set({ v: 1, addedAt: new Date(START) });

  const call: World['call'] = (name, who, options = {}) => {
    clock += STEP_MS;
    const request: CallRequest = {
      auth: who
        ? {
            uid: who.uid,
            token: {
              ...(who.email === undefined ? {} : { email: who.email }),
              email_verified: who.emailVerified ?? false,
              ...(who.name === undefined ? {} : { name: who.name }),
            },
          }
        : null,
      app: options.hasAppCheck === false ? undefined : { appId: 'test' },
      data: {
        build: options.build ?? CLIENT_BUILD,
        requestId: options.requestId ?? newRequestId(),
        ...(options.orgId === undefined ? {} : { orgId: options.orgId }),
        input: options.input ?? {},
      },
    };
    return CALLABLES[name].run(request, deps) as Promise<Run<typeof name>>;
  };

  return {
    db,
    deps,
    advance: (ms) => {
      clock += ms;
    },
    deletedAuthUsers,
    sentPushes,
    user,
    superAdmin,
    call,
    close: () => db.terminate(),
  };
}

export type SeededOrg = { orgId: string; admin: Who; adminMemberId: string };

/** An org with one active admin, made the real way: created by the super-admin, joined by invite. */
export async function seedOrg(world: World, label: string): Promise<SeededOrg> {
  const admin = world.user(`admin-${label}`);
  const created = await world.call('createOrg', world.superAdmin, {
    input: { name: `Org ${label}`, firstAdminEmail: admin.email },
  });
  if (!created.ok || !('inviteToken' in created) || created.inviteToken === null) {
    throw new Error(`createOrg failed: ${JSON.stringify(created)}`);
  }
  const joined = await world.call('redeemInvite', admin, {
    input: { token: created.inviteToken },
  });
  if (!joined.ok) throw new Error(`redeemInvite failed: ${JSON.stringify(joined)}`);
  const access = await world.db.doc(`orgs/${created.orgId}/access/${admin.uid}`).get();
  return { orgId: created.orgId, admin, adminMemberId: String(access.get('memberId')) };
}

/** A user who asked to join through a fresh org link; `approve` makes them an active member. */
export async function seedMember(
  world: World,
  org: SeededOrg,
  label: string,
  approve = true,
): Promise<{ who: Who; memberId: string }> {
  const who = world.user(label);
  const invite = await world.call('createOrgInvite', org.admin, {
    orgId: org.orgId,
    input: { kind: 'org' },
  });
  if (!invite.ok || !('token' in invite))
    throw new Error(`invite failed: ${JSON.stringify(invite)}`);
  const joined = await world.call('redeemInvite', who, { input: { token: invite.token } });
  if (!joined.ok) throw new Error(`join failed: ${JSON.stringify(joined)}`);
  const access = await world.db.doc(`orgs/${org.orgId}/access/${who.uid}`).get();
  const memberId = String(access.get('memberId'));
  if (approve) {
    const decided = await world.call('decideJoinRequest', org.admin, {
      orgId: org.orgId,
      input: { memberId, decision: 'approve' },
    });
    if (!decided.ok) throw new Error(`approve failed: ${JSON.stringify(decided)}`);
  }
  return { who, memberId };
}
