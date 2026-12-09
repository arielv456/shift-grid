// The only way the client changes anything: a callable, wrapped in the envelope every
// callable expects — the client build, a request ID that makes a retry safe, and the org.
import { CLIENT_BUILD } from '@shift-grid/rules';
import { httpsCallable } from 'firebase/functions';
import { z } from 'zod';
import { functions } from '../firebase.ts';
import { actionKey, repeatWhileBusy, requestIdFor, settle } from './retry-ids.ts';
import { markClientStale } from './stale-client.ts';

/** Codes every callable can answer with, before its own logic runs. */
export type CommonCode =
  | 'UNAUTHENTICATED'
  | 'APP_CHECK'
  | 'INVALID_INPUT'
  | 'STALE_CLIENT'
  | 'RATE_LIMITED'
  | 'NOT_ALLOWED'
  /** Client side only: the call never got an answer (offline, timeout, server failure). */
  | 'NETWORK';

export type Answer<Data extends object = object, Code extends string = never> =
  ({ ok: true } & Data) | { ok: false; code: Code | CommonCode };

const answerShape = z.union([
  z.looseObject({ ok: z.literal(true) }),
  z.looseObject({ ok: z.literal(false), code: z.string() }),
]);

function newRequestId(): string {
  return crypto.randomUUID();
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

const isBusy = (data: unknown): boolean =>
  typeof data === 'object' && data !== null && 'code' in data && data.code === 'BUSY';

type CallOptions = {
  orgId?: string;
  /** How long to wait for the answer, in ms, for a callable that works longer than the SDK's default 70 s. */
  timeout?: number;
};

/**
 * Calls a callable and returns its answer. Never throws: a call that got no answer comes back as
 * `{ ok: false, code: 'NETWORK' }`, so every caller handles failure the same way (no silent failure).
 * The answer type is the callable's own; the server is the one that validates it.
 * A call that got no answer keeps its request ID, so trying the same action again can't do it twice
 * (retry-ids.ts). A `BUSY` answer is repeated with the same ID a few times before it is returned.
 */
export async function call<Result extends Answer<object, string>>(
  name: string,
  input: object,
  options: CallOptions = {},
): Promise<Result> {
  const { key, envelope } = prepared(name, input, options);
  const send = () => sendOnce(name, options, envelope);
  try {
    const response = await repeatWhileBusy(send, (sent) => isBusy(sent.data), pause);
    settle(key);
    return (answerOf(response.data) ?? NETWORK) as Result;
  } catch {
    return NETWORK as Result;
  }
}

const NETWORK = { ok: false, code: 'NETWORK' } as const;

/** The action's key, and the envelope with its request ID: the same ID while an earlier try is unsettled. */
function prepared(name: string, input: object, options: CallOptions) {
  const key = actionKey(name, options.orgId, input);
  const envelope = {
    build: CLIENT_BUILD,
    requestId: requestIdFor(key, newRequestId),
    ...(options.orgId === undefined ? {} : { orgId: options.orgId }),
    input,
  };
  return { key, envelope };
}

const sendOnce = (name: string, options: CallOptions, envelope: object) =>
  httpsCallable(
    functions,
    name,
    options.timeout === undefined ? undefined : { timeout: options.timeout },
  )(envelope);

/** The answer when it has the shape every callable answers with; a stale client is marked. */
function answerOf(data: unknown): Answer<object, string> | null {
  const answer = answerShape.safeParse(data);
  if (!answer.success) return null;
  if (!answer.data.ok && answer.data.code === 'STALE_CLIENT') markClientStale();
  return answer.data;
}
