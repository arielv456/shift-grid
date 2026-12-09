// Firebase client setup. The client reads Firestore and calls functions; it never writes.
import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import {
  APPCHECK_SITE_KEY,
  FIREBASE_OPTIONS,
  FIRESTORE_DATABASE_ID,
  FUNCTIONS_REGION,
  PUSH_APP_NAME,
  USE_EMULATORS,
} from './config.ts';

export const app = initializeApp(FIREBASE_OPTIONS);
/** Messaging and installations only: never the app the callables run on. */
export const pushApp = initializeApp(FIREBASE_OPTIONS, PUSH_APP_NAME);

// App Check (reCAPTCHA Enterprise) on every callable. Skipped against the emulators.
if (!USE_EMULATORS && APPCHECK_SITE_KEY) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(APPCHECK_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
}

export const auth = getAuth(app);
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const functions = getFunctions(app, FUNCTIONS_REGION);

if (USE_EMULATORS) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
