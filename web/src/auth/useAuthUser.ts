import { onAuthStateChanged, type User } from 'firebase/auth';
import { useSyncExternalStore } from 'react';
import { auth } from '../firebase.ts';

/** `undefined` while Firebase restores the session, `null` when signed out. */
export type AuthState = User | null | undefined;

let current: AuthState = undefined;
const listeners = new Set<() => void>();
onAuthStateChanged(auth, (user) => {
  current = user;
  for (const listener of listeners) listener();
});

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The signed-in Firebase user, kept in sync with Firebase Auth. */
export function useAuthUser(): AuthState {
  return useSyncExternalStore(subscribe, () => current);
}
