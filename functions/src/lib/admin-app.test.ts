// The default Admin app, whatever other apps exist: the Functions SDK makes its own app to verify callable
// requests, so "some app exists" does not mean the default one does (the test push failed on exactly that).
import { deleteApp, getApps, initializeApp } from 'firebase-admin/app';
import { afterEach, describe, expect, it } from 'vitest';
import { adminApp } from './admin-app.ts';

afterEach(async () => {
  await Promise.all(getApps().map((app) => deleteApp(app)));
});

describe('adminApp', () => {
  it('creates the default app when only another app exists', () => {
    initializeApp({ projectId: 'demo-admin-app' }, '__FIREBASE_FUNCTIONS_SDK__');
    expect(adminApp().name).toBe('[DEFAULT]');
  });

  it('returns the same default app on every call', () => {
    expect(adminApp()).toBe(adminApp());
    expect(getApps()).toHaveLength(1);
  });
});
