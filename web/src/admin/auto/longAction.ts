// Running auto-assign and publishing a draft can take up to about two minutes. Their state lives
// outside the screen, keyed by the org and the period, so the admin can leave the screen while the server
// works and come back to "running" and then the result. The draft listener stays the source of truth
// (autoDraft.ts `isPendingDone`); this only remembers what this browser asked for.
import { useSyncExternalStore } from 'react';
import type { Answer } from '../../api/call.ts';
import type { LongError, LongKind, Pending } from './autoDraft.ts';

export type LongState = {
  pending: Pending | null;
  /** The last refusal, until the next attempt or until dismissed. */
  error: LongError | null;
  /** The draft a run made or a publish touched, followed once it leaves the open drafts. */
  draftId: string | null;
  /** The counts of the last publish's answer. */
  published: { published: number; skipped: number } | null;
};

const EMPTY: LongState = { pending: null, error: null, draftId: null, published: null };
const states = new Map<string, LongState>();
const listeners = new Set<() => void>();

export const longStateOf = (key: string): LongState => states.get(key) ?? EMPTY;

function update(key: string, change: Partial<LongState>): void {
  states.set(key, { ...longStateOf(key), ...change });
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLongState(key: string): LongState {
  return useSyncExternalStore(subscribe, () => longStateOf(key));
}

export const clearLongError = (key: string): void => {
  update(key, { error: null });
};

type Start = { kind: LongKind; fromDraftId: string | null; followDraftId?: string };

function begin(key: string, { kind, fromDraftId, followDraftId }: Start): void {
  update(key, {
    pending: { kind, startedAt: Date.now(), fromDraftId },
    error: null,
    ...(kind === 'publish' ? { published: null } : {}),
    ...(followDraftId === undefined ? {} : { draftId: followDraftId }),
  });
}

const failed = ({ kind, fromDraftId }: Start, code: string): Partial<LongState> => ({
  error: { kind, code, fromDraftId },
});

/**
 * Starts a run or a publish unless one is already waiting for its answer. `onOk` turns the answer into
 * what to remember (the new draft, the published counts).
 */
export function startLong<Result extends Answer<object, string>>(
  key: string,
  start: Start,
  send: () => Promise<Result>,
  onOk: (answer: Extract<Result, { ok: true }>) => Partial<LongState>,
): void {
  if (longStateOf(key).pending !== null) return;
  begin(key, start);
  // `call` never rejects: a call that got no answer comes back as the NETWORK code.
  void send().then((answer) => {
    const change = answer.ok
      ? onOk(answer as Extract<Result, { ok: true }>)
      : failed(start, answer.code);
    update(key, { pending: null, ...change });
  });
}
