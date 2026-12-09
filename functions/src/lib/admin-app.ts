// The default Firebase Admin app, created on first use. Never "the first app there is": the Functions SDK
// creates its own app to verify callable requests, so inside a callable `getApps()` is not empty while the
// default app may not exist yet, and `getMessaging()` without an app then throws `app/no-app`.
import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';

const DEFAULT_APP_NAME = '[DEFAULT]';

export function adminApp(): App {
  return getApps().some((app) => app.name === DEFAULT_APP_NAME) ? getApp() : initializeApp();
}
