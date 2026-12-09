// Google sign-in only, by redirect (works in an installed iPhone PWA because authDomain is the
// site). The redirect comes back to the page it left, so a join link survives the round trip.
import { GoogleAuthProvider, getRedirectResult, signInWithRedirect, signOut } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { auth } from '../firebase.ts';
import { unregisterThisDevice } from '../push/device.ts';

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

type GoogleSignIn = { signIn: () => void; isRedirecting: boolean; hasError: boolean };

/** A failed round trip reports here, after the page has loaded again. */
function useRedirectError(setHasError: (hasError: boolean) => void): void {
  useEffect(() => {
    getRedirectResult(auth).catch(() => {
      setHasError(true);
    });
  }, [setHasError]);
}

export function useGoogleSignIn(): GoogleSignIn {
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [hasError, setHasError] = useState(false);
  useRedirectError(setHasError);
  function signIn(): void {
    setHasError(false);
    setIsRedirecting(true);
    signInWithRedirect(auth, provider).catch(() => {
      setIsRedirecting(false);
      setHasError(true);
    });
  }

  return { signIn, isRedirecting, hasError };
}

export function signOutOfApp(): void {
  // This device stops receiving the user's notifications first, while the call can still
  // name the user. Signing out cannot fail in a way the user can act on; the auth listener shows the result.
  void unregisterThisDevice().then(() => signOut(auth));
}
