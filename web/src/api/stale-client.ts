// `STALE_CLIENT`: once the server says this build is too old, the whole app shows a blocking banner.
import { useSyncExternalStore } from 'react';

let isStale = false;
const listeners = new Set<() => void>();

export function markClientStale(): void {
  if (isStale) return;
  isStale = true;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useIsClientStale(): boolean {
  return useSyncExternalStore(subscribe, () => isStale);
}
