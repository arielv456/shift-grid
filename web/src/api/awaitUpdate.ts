// A server answer comes back before the screen's listener brings the change. Until the data the
// screen shows has moved, the control that made the change stays busy: otherwise it is enabled again while
// it still shows the old value, and a second press sends a change computed from stale data.
import { useEffect, useRef, useState } from 'react';

/**
 * The longest a control waits for the listener after an ok answer. A change that writes nothing the screen
 * listens to (a save with nothing changed) never moves the data, so the wait has to end on its own.
 */
export const AWAIT_UPDATE_CAP_MS = 4_000;

/**
 * True when any watched value is a different object than it was. Each listener snapshot is a new object
 * (`useSubscription`), so a changed identity means a newer snapshot has arrived.
 */
export function hasMoved(since: readonly unknown[], now: readonly unknown[]): boolean {
  return since.length !== now.length || since.some((value, index) => !Object.is(value, now[index]));
}

/** Still waiting: an ok answer came back, and the data the screen shows is the same as at the press. */
export function isAwaiting(since: readonly unknown[] | null, now: readonly unknown[]): boolean {
  return since !== null && since.length > 0 && !hasMoved(since, now);
}

export type Requested<T> = {
  /** What a toggle shows: the value asked for while its change is on its way, else the stored one. */
  show: (stored: T) => T;
  request: (value: T) => void;
};

/**
 * A toggle that waits for the listener looks as if the press did nothing. While `isBusy`, it shows
 * the value the user asked for; this is the user's request, not a copy of server data (AGENTS): once
 * the action ends, the stored value is shown again, so a refusal puts the old value back.
 */
export function useRequested<T>(isBusy: boolean): Requested<T> {
  const [requested, setRequested] = useState<{ value: T } | null>(null);
  return {
    show: (stored) => (isBusy && requested !== null ? requested.value : stored),
    request: (value) => {
      setRequested({ value });
    },
  };
}

export type AwaitUpdate = {
  isWaiting: boolean;
  /**
   * After an ok answer: wait until `watched` is no longer `since`, the values seen at the press. `onShown`
   * runs once the wait is over, so a sheet closes when the screen behind it shows the change.
   */
  waitFrom: (since: readonly unknown[], onShown?: () => void) => void;
};

type ShownRef = { current: (() => void) | null };
type Waiting = {
  waitId: { current: number };
  shown: ShownRef;
  isMounted: { current: boolean };
  setSince: (values: readonly unknown[] | null) => void;
};

/** Runs what waited for the change, once. */
function runShown(shown: ShownRef): void {
  const next = shown.current;
  shown.current = null;
  next?.();
}

/**
 * Telling the screen the wait is over is a side effect, not derived state. `since` is a dependency too:
 * when the snapshot came before the answer, `isWaiting` is false before and after `waitFrom`.
 */
function useRunWhenShown(isWaiting: boolean, since: unknown, shown: ShownRef): void {
  useEffect(() => {
    if (!isWaiting) runShown(shown);
  }, [isWaiting, since, shown]);
}

/**
 * The change itself can take the control off the screen (an approved request leaves the list, a turn
 * moves on); the follow-up (a toast) still runs, whether that happens before the answer or after it.
 */
function useRunOnUnmount(shown: ShownRef): { current: boolean } {
  const isMounted = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      runShown(shown);
    };
  }, [shown]);
  return isMounted;
}

function startWait(waiting: Waiting, values: readonly unknown[], onShown?: () => void): void {
  const { waitId, shown, isMounted, setSince } = waiting;
  if (!isMounted.current) {
    onShown?.();
    return;
  }
  waitId.current += 1;
  const id = waitId.current;
  shown.current = onShown ?? null;
  setSince(values);
  window.setTimeout(() => {
    if (waitId.current === id) setSince(null);
  }, AWAIT_UPDATE_CAP_MS);
}

/**
 * `watched` are the listener values the screen renders the change from (a document, a collection). The
 * answer may arrive after the snapshot; comparing with the values at the press covers both orders.
 */
export function useAwaitUpdate(watched: readonly unknown[]): AwaitUpdate {
  const [since, setSince] = useState<readonly unknown[] | null>(null);
  const waitId = useRef(0);
  const shown = useRef<(() => void) | null>(null);
  const isWaiting = isAwaiting(since, watched);
  useRunWhenShown(isWaiting, since, shown);
  const isMounted = useRunOnUnmount(shown);
  return {
    isWaiting,
    waitFrom: (values, onShown) => {
      startWait({ waitId, shown, isMounted, setSince }, values, onShown);
    },
  };
}
