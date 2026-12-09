// Offline, or an old build the server refuses, turns a screen's actions off.
import { useIsClientStale } from '../api/stale-client.ts';
import { useOnline } from './useOnline.ts';

export function useCanAct(): boolean {
  const isConnected = useOnline();
  const isStale = useIsClientStale();
  return isConnected && !isStale;
}
