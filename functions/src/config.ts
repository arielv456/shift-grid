// The only place for deployment values on the server.
// Values are fixed at build time from `VITE_*` environment variables — the same names the web build uses —
// with defaults from config/firebase-web.local.json (gitignored). No dotenv files: a restore drill
// rebuilds with another VITE_FIRESTORE_DATABASE_ID.
// Only these four keys are read, so nothing else from the build environment lands in the bundle;
// secrets are never `VITE_*` values (they live in Secret Manager).
import project from '../../config/firebase-web.local.json';
import { parseFunctionsConfig, projectMismatch } from './config-schema.ts';

const buildEnv: Record<string, unknown> = {
  VITE_SITE_ORIGIN: import.meta.env.VITE_SITE_ORIGIN,
  VITE_FIRESTORE_DATABASE_ID: import.meta.env.VITE_FIRESTORE_DATABASE_ID,
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  VITE_APPCHECK_SITE_KEY: import.meta.env.VITE_APPCHECK_SITE_KEY,
};
const config = parseFunctionsConfig(buildEnv, {
  siteOrigin: project.siteOrigin,
  firestoreDatabaseId: '(default)',
  projectId: project.projectId,
});

const mismatch = projectMismatch(config.builtForProject, {
  GCLOUD_PROJECT: process.env.GCLOUD_PROJECT,
  FUNCTIONS_EMULATOR: process.env.FUNCTIONS_EMULATOR,
});
if (mismatch) throw new Error(mismatch);

/** Cloud Functions region. */
export const FUNCTIONS_REGION = 'me-west1';
/** Firestore database ID — a restore goes into a new database and is switched here. */
export const FIRESTORE_DATABASE_ID = config.firestoreDatabaseId;
/** Public site origin for links in emails, invites and the calendar feed. */
export const SITE_ORIGIN = config.siteOrigin;
/**
 * The domain in every calendar event's UID. The same in every environment and permanent:
 * subscribed calendars match events by UID, so changing it would duplicate every event.
 */
export const ICS_UID_DOMAIN = 'shift-grid.web.app';
/** App Check is enforced on every callable wherever the build carries a site key. */
export const IS_APP_CHECK_ENFORCED = config.isAppCheckEnforced;
/** Every function sets maxInstances; auto-assign overrides with 2. */
export const DEFAULT_MAX_INSTANCES = 10;
