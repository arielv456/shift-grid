// The only place for deployment values. Everything else imports from here.
// Base values: config/firebase-web.local.json (gitignored, public once deployed). Vite env
// (`VITE_*`, see web/env.example) overrides them — a restore into a new database switches values here.
import project from '../../config/firebase-web.local.json';
import { parseWebConfig } from './config-schema.ts';

const config = parseWebConfig(import.meta.env, {
  apiKey: project.apiKey,
  projectId: project.projectId,
  appId: project.appId,
  messagingSenderId: project.messagingSenderId,
  siteOrigin: project.siteOrigin,
  vapidKey: project.vapidKey,
  functionsRegion: 'me-west1',
  firestoreDatabaseId: '(default)',
});

/** Public site origin; also the Auth `authDomain` so redirect sign-in works in an installed iPhone PWA. */
export const SITE_ORIGIN = config.siteOrigin;
/**
 * The domain in every calendar event's UID. Permanent and the same on every project, unlike
 * the site origin, so a shift file and the feed name one event alike (functions/src/config.ts has the same).
 */
export const ICS_UID_DOMAIN = 'shift-grid.web.app';
/** Cloud Functions region. */
export const FUNCTIONS_REGION = config.functionsRegion;
/** Firestore database ID — a restore goes into a new database and is switched here. */
export const FIRESTORE_DATABASE_ID = config.firestoreDatabaseId;
export const APPCHECK_SITE_KEY = config.appCheckSiteKey;
export const USE_EMULATORS = config.useEmulators;
/** FCM Web Push public key; undefined until the key pair is created. */
export const FCM_VAPID_KEY = config.fcmVapidKey;
export const FIREBASE_OPTIONS = config.firebaseOptions;
/**
 * Push runs on its own named Firebase app, in the page and the service worker alike. The
 * Functions SDK calls the legacy messaging getToken on its app with every callable, which turns
 * that app's FID registration into a token, so FCM no longer knows the FID (firebase-js-sdk#10135).
 * TODO: use the default app again once the SDK stops doing that.
 */
export const PUSH_APP_NAME = 'push';
/** Spike test pages exist only on staging and against the local emulators, never in a prod build. */
export const HAS_SPIKE_PAGES = config.hasSpikePages;
