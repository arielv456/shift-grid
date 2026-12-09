// Offline: whether the browser has a connection. A Firestore listener keeps serving its cache when
// the connection drops and raises no error, so the offline bar and the disabled pick buttons follow the
// browser's own online state.
import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void): () => void {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine);
}
