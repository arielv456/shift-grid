import { describe, expect, it } from 'vitest';
import { parseWebConfig, type WebConfigDefaults } from './config-schema.ts';

const defaults: WebConfigDefaults = {
  apiKey: 'test-key',
  projectId: 'demo-project',
  appId: 'test-app',
  messagingSenderId: '1',
  siteOrigin: 'https://demo-project.example.test',
  functionsRegion: 'test-region',
  firestoreDatabaseId: 'test-db',
  vapidKey: '',
};

describe('parseWebConfig', () => {
  it('uses the site host as authDomain', () => {
    expect(parseWebConfig({}, defaults).firebaseOptions.authDomain).toBe(
      'demo-project.example.test',
    );
  });

  it('follows an overridden site origin, so prod signs in on its own domain', () => {
    const config = parseWebConfig({ VITE_SITE_ORIGIN: 'https://app.example.test' }, defaults);
    expect(config.siteOrigin).toBe('https://app.example.test');
    expect(config.firebaseOptions.authDomain).toBe('app.example.test');
  });

  it('takes region and database ID from the defaults unless env overrides them', () => {
    expect(parseWebConfig({}, defaults)).toMatchObject({
      functionsRegion: 'test-region',
      firestoreDatabaseId: 'test-db',
    });
    expect(
      parseWebConfig({ VITE_FIRESTORE_DATABASE_ID: 'restored' }, defaults).firestoreDatabaseId,
    ).toBe('restored');
  });

  it('leaves App Check off and emulators off by default', () => {
    expect(parseWebConfig({}, defaults)).toMatchObject({
      appCheckSiteKey: undefined,
      useEmulators: false,
    });
  });

  it('rejects a site origin that is not a URL', () => {
    expect(() => parseWebConfig({ VITE_SITE_ORIGIN: 'not a url' }, defaults)).toThrow();
  });

  it('has no Web Push key while the default is empty, and prefers the one from the environment', () => {
    expect(parseWebConfig({}, defaults).fcmVapidKey).toBeUndefined();
    const withDefault = { ...defaults, vapidKey: 'default-key' };
    expect(parseWebConfig({}, withDefault).fcmVapidKey).toBe('default-key');
    expect(parseWebConfig({ VITE_FCM_VAPID_KEY: 'env-key' }, withDefault).fcmVapidKey).toBe(
      'env-key',
    );
  });

  it('never lends the default project its Web Push key to a build for another project', () => {
    const withDefault = { ...defaults, vapidKey: 'default-key' };
    const other = parseWebConfig({ VITE_FIREBASE_PROJECT_ID: 'other-project' }, withDefault);
    expect(other.fcmVapidKey).toBeUndefined();
  });

  it('offers spike pages only for the default project or against the emulators', () => {
    expect(parseWebConfig({}, defaults).hasSpikePages).toBe(true);
    const other = { VITE_FIREBASE_PROJECT_ID: 'other-project' };
    expect(parseWebConfig(other, defaults).hasSpikePages).toBe(false);
    expect(parseWebConfig({ ...other, VITE_USE_EMULATORS: 'true' }, defaults).hasSpikePages).toBe(
      true,
    );
  });
});
