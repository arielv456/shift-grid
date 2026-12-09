// The one way a callable is defined (AGENTS.md). `withMember`, `withUser` and `withPlatformAdmin` build
// a definition; `runCallable` runs the checks that are the same for every callable, in a fixed order, and
// only then the handler. The checks live here and not in each function so that the isolation tests can walk
// every definition with every kind of caller.
//
// Every answer is data: `{ ok: true, … }` or `{ ok: false, code }`. Nothing here throws for a refusal, and a
// refusal never says why beyond its code, so a caller from another org learns nothing.
import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';
import { parseAccess, parseOrg, type Access, type Org, type Role } from '@shift-grid/rules';
import { z } from 'zod';
import type { MailDeps } from '../email/gmail.ts';
import type { PushMessage, PushOutcome } from '../notify/channels.ts';
import { takeFromRateLimit, type RateLimit } from './rate-limit.ts';

/** Refusals every callable can answer before its own logic runs. */
export const REFUSALS = [
  'UNAUTHENTICATED',
  'APP_CHECK',
  'INVALID_INPUT',
  'STALE_CLIENT',
  'RATE_LIMITED',
  'NOT_ALLOWED',
] as const;
export type Refusal = (typeof REFUSALS)[number];

export type Failure<Code extends string = string> = {
  ok: false;
  code: Code;
  params?: Record<string, string | number | null>;
};
export type Answer<T extends object = object, Code extends string = string> =
  ({ ok: true } & T) | Failure<Code>;

/** The part of a callable request the checks read. The token is Google's, already verified by the SDK. */
export type CallRequest = {
  auth?:
    | {
        uid: string;
        token: { email?: string; email_verified?: boolean; name?: string; picture?: string };
      }
    | null
    | undefined;
  /** Present when the request carried a valid App Check token. */
  app?: unknown;
  data: unknown;
};

export type Deps = {
  db: Firestore;
  now: () => number;
  /** On wherever the build has an App Check key. */
  enforceAppCheck: boolean;
  /** Clients older than this build get `STALE_CLIENT`. */
  minClientBuild: number;
  /** Delete my account: removes the sign-in; a user already gone is not an error. */
  deleteAuthUser: (uid: string) => Promise<void>;
  /** FCM web push, one outcome per message, in order (notify/senders.ts). */
  sendPush: (messages: PushMessage[]) => Promise<PushOutcome[]>;
  /** A pause; tests pass one that returns at once. */
  wait: (ms: number) => Promise<void>;
  /** The orgs' own Gmail accounts. */
  mail: MailDeps;
};

export type Caller = {
  uid: string;
  /** The Google email, only when Google says it is verified (email match). */
  verifiedEmail: string | null;
  displayName: string | null;
  photoURL: string | null;
};

type BaseContext = { caller: Caller; deps: Deps; requestId: string };
export type UserContext = BaseContext;
export type PlatformAdminContext = BaseContext;
export type MemberContext = BaseContext & {
  orgId: string;
  org: Org;
  memberId: string;
  role: Role;
  /** `orgs/{orgId}/requests/{requestId}`: written by `finish` in the handler's own transaction. */
  requestRef: DocumentReference;
};

/** What every client sends around a callable's own input. */
const envelope = z.object({
  build: z.number().int().min(0),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  orgId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,128}$/)
    .optional(),
  input: z.unknown(),
});

type Kind = 'member' | 'user' | 'platformAdmin';
type ContextOf<K extends Kind> = K extends 'member'
  ? MemberContext
  : K extends 'user'
    ? UserContext
    : PlatformAdminContext;

export type CallableDefinition<K extends Kind = Kind, I = unknown, O extends Answer = Answer> = {
  kind: K;
  /** For `member`: the least role that may call. */
  role: K extends 'member' ? Role : null;
  input: z.ZodType<I>;
  rateLimit: RateLimit;
  handler: (context: ContextOf<K>, input: I) => Promise<O>;
};

type Options<K extends Kind, I, O extends Answer> = Pick<
  CallableDefinition<K, I, O>,
  'input' | 'rateLimit' | 'handler'
>;

/**
 * A callable ready to run: who may call it, and `run`, which does every shared check and then the
 * handler. The input type stays inside, so callables of any shape fit in one table.
 */
export type Callable<O extends Answer = Answer> = {
  kind: Kind;
  role: Role | null;
  rateLimit: RateLimit;
  run: (request: CallRequest, deps: Deps) => Promise<O | Failure<Refusal>>;
};

const callable = <K extends Kind, I, O extends Answer>(
  definition: CallableDefinition<K, I, O>,
): Callable<O> => ({
  kind: definition.kind,
  role: definition.role,
  rateLimit: definition.rateLimit,
  run: (request, deps) => runCallable(definition, request, deps),
});

/** An active member of an active org, with at least `role` (read from `access`, never from claims). */
export const withMember = <I, O extends Answer>(
  role: Role,
  options: Options<'member', I, O>,
): Callable<O> => callable({ kind: 'member', role, ...options });

/** Signed in, no org yet: joining, invites, profile (AGENTS.md). */
export const withUser = <I, O extends Answer>(options: Options<'user', I, O>): Callable<O> =>
  callable({ kind: 'user', role: null, ...options });

/** The platform owner. */
export const withPlatformAdmin = <I, O extends Answer>(
  options: Options<'platformAdmin', I, O>,
): Callable<O> => callable({ kind: 'platformAdmin', role: null, ...options });

const refuse = (code: Refusal): Failure<Refusal> => ({ ok: false, code });

function callerOf(auth: NonNullable<CallRequest['auth']>): Caller {
  const { email, email_verified: isVerified, name, picture } = auth.token;
  return {
    uid: auth.uid,
    verifiedEmail: isVerified === true && email ? email.toLowerCase() : null,
    displayName: name ?? null,
    photoURL: picture ?? null,
  };
}

const requestRecord = z.object({ v: z.literal(1), uid: z.string(), result: z.unknown() });

/** Loads the org and the caller's access document and decides whether the caller may act in the org. */
async function memberContext(
  base: BaseContext,
  orgId: string,
  role: Role,
): Promise<MemberContext | null> {
  const orgRef = base.deps.db.doc(`orgs/${orgId}`);
  const found = await readMembership(base.deps.db, orgRef, base.caller.uid);
  if (!found || !mayAct(found, role)) return null;
  const { org, access } = found;
  const requestRef = orgRef.collection('requests').doc(base.requestId);
  return { ...base, orgId, org, memberId: access.memberId, role: access.role, requestRef };
}

type Membership = { org: Org; access: Access };

async function readMembership(
  db: Firestore,
  orgRef: DocumentReference,
  uid: string,
): Promise<Membership | null> {
  const [orgSnap, accessSnap] = await db.getAll(orgRef, orgRef.collection('access').doc(uid));
  if (!orgSnap?.exists || !accessSnap?.exists) return null;
  return { org: parseOrg(orgSnap.data()), access: parseAccess(accessSnap.data()) };
}

/** An active member of an active org, an admin where the callable needs one. */
const mayAct = ({ org, access }: Membership, role: Role): boolean =>
  org.status === 'active' &&
  access.status === 'active' &&
  (role !== 'admin' || access.role === 'admin');

/**
 * Runs a callable: sign-in → App Check → envelope → client build → rate limit → who the caller is →
 * the callable's input → a repeated request → the handler.
 */
export async function runCallable<K extends Kind, I, O extends Answer>(
  definition: CallableDefinition<K, I, O>,
  request: CallRequest,
  deps: Deps,
): Promise<O | Failure<Refusal>> {
  const admitted = admit(request, deps);
  if ('ok' in admitted) return admitted;
  const { caller, sent } = admitted;
  if (!(await takeFromRateLimit(deps.db, caller.uid, definition.rateLimit, deps.now()))) {
    return refuse('RATE_LIMITED');
  }
  const base: BaseContext = { caller, deps, requestId: sent.requestId };
  if (definition.kind !== 'member') return runOutsideOrg(definition, base, sent.input);
  return runMember(definition as CallableDefinition<'member', I, O>, base, sent);
}

type Envelope = z.infer<typeof envelope>;

/** Sign-in → App Check → envelope → client build: the checks before anything is read. */
function admit(
  request: CallRequest,
  deps: Deps,
): { caller: Caller; sent: Envelope } | Failure<Refusal> {
  if (!request.auth) return refuse('UNAUTHENTICATED');
  if (deps.enforceAppCheck && !request.app) return refuse('APP_CHECK');
  const parsed = envelope.safeParse(request.data);
  if (!parsed.success) return refuse('INVALID_INPUT');
  if (parsed.data.build < deps.minClientBuild) return refuse('STALE_CLIENT');
  return { caller: callerOf(request.auth), sent: parsed.data };
}

/** A user or platform-admin callable: the platform admin is checked before the input. */
async function runOutsideOrg<K extends Kind, I, O extends Answer>(
  definition: CallableDefinition<K, I, O>,
  base: BaseContext,
  raw: unknown,
): Promise<O | Failure<Refusal>> {
  if (definition.kind === 'platformAdmin') {
    const admin = await base.deps.db.doc(`platformAdmins/${base.caller.uid}`).get();
    if (!admin.exists) return refuse('NOT_ALLOWED');
  }
  const input = definition.input.safeParse(raw);
  if (!input.success) return refuse('INVALID_INPUT');
  return (definition as CallableDefinition<'user', I, O>).handler(base, input.data);
}

/** A member callable: who the caller is → the callable's input → a repeated request → the handler. */
async function runMember<I, O extends Answer>(
  definition: CallableDefinition<'member', I, O>,
  base: BaseContext,
  sent: Envelope,
): Promise<O | Failure<Refusal>> {
  if (sent.orgId === undefined) return refuse('INVALID_INPUT');
  const context = await memberContext(base, sent.orgId, definition.role);
  // Membership is decided before the input is judged, so an outsider can't probe an org with shaped inputs.
  if (!context) return refuse('NOT_ALLOWED');
  const input = definition.input.safeParse(sent.input);
  if (!input.success) return refuse('INVALID_INPUT');
  const earlier = earlierAnswer<O>(await context.requestRef.get(), base.caller.uid);
  return earlier ?? definition.handler(context, input.data);
}

/**
 * The answer already recorded under a request ID, or null when there is none. A request ID
 * belongs to whoever used it first: anyone else is refused.
 */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the answer type it stored
export function earlierAnswer<O extends Answer>(
  snap: DocumentSnapshot | undefined,
  uid: string,
): O | Failure<Refusal> | null {
  if (snap?.exists !== true) return null;
  const record = requestRecord.parse(snap.data());
  return record.uid === uid ? (record.result as O) : refuse('NOT_ALLOWED');
}

/**
 * Records the answer under the request ID, inside the handler's transaction, so a repeated call returns
 * the first answer instead of acting twice. `create` fails the transaction if two calls race.
 */
export function finish<O extends Answer>(
  transaction: Transaction,
  context: MemberContext,
  answer: O,
): O {
  transaction.create(context.requestRef, {
    v: 1,
    orgId: context.orgId,
    at: new Date(context.deps.now()),
    uid: context.caller.uid,
    result: answer,
    // TTL field: Firestore deletes the record 7 days later.
    expireAt: new Date(context.deps.now() + REQUEST_TTL_MS),
  });
  return answer;
}

const REQUEST_TTL_MS = 7 * 24 * 60 * 60 * 1000;
