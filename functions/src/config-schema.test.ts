import { describe, expect, it } from 'vitest';
import { parseFunctionsConfig, projectMismatch } from './config-schema.ts';

const defaults = {
  siteOrigin: 'https://demo-project.example.test',
  firestoreDatabaseId: 'test-db',
  projectId: 'demo-project',
};

describe('parseFunctionsConfig', () => {
  it('uses the defaults when nothing is given, and for unset CI variables (empty strings)', () => {
    const expected = {
      siteOrigin: defaults.siteOrigin,
      firestoreDatabaseId: 'test-db',
      builtForProject: 'demo-project',
      isAppCheckEnforced: false,
    };
    expect(parseFunctionsConfig({}, defaults)).toEqual(expected);
    expect(
      parseFunctionsConfig({ VITE_SITE_ORIGIN: '', VITE_FIRESTORE_DATABASE_ID: '' }, defaults),
    ).toEqual(expected);
  });

  it('takes the site origin, database ID and project from the build environment', () => {
    const config = parseFunctionsConfig(
      {
        VITE_SITE_ORIGIN: 'https://app.example.test',
        VITE_FIRESTORE_DATABASE_ID: 'restored',
        VITE_FIREBASE_PROJECT_ID: 'other-project',
        VITE_APPCHECK_SITE_KEY: 'site-key',
      },
      defaults,
    );
    expect(config).toEqual({
      siteOrigin: 'https://app.example.test',
      firestoreDatabaseId: 'restored',
      builtForProject: 'other-project',
      isAppCheckEnforced: true,
    });
  });

  it('refuses to build for another project without the App Check key, except a local demo project', () => {
    expect(() =>
      parseFunctionsConfig({ VITE_FIREBASE_PROJECT_ID: 'other-project' }, defaults),
    ).toThrow(/VITE_APPCHECK_SITE_KEY/);
    expect(
      parseFunctionsConfig({ VITE_FIREBASE_PROJECT_ID: 'demo-local' }, defaults).isAppCheckEnforced,
    ).toBe(false);
  });

  it('enforces App Check exactly when the build carries a site key', () => {
    const withKey = parseFunctionsConfig({ VITE_APPCHECK_SITE_KEY: 'site-key' }, defaults);
    expect(withKey.isAppCheckEnforced).toBe(true);
    expect(parseFunctionsConfig({ VITE_APPCHECK_SITE_KEY: '' }, defaults).isAppCheckEnforced).toBe(
      false,
    );
  });

  it('rejects a site origin that is not a URL', () => {
    expect(() => parseFunctionsConfig({ VITE_SITE_ORIGIN: 'not a url' }, defaults)).toThrow();
  });
});

describe('projectMismatch', () => {
  it('reports a bundle running in a project it was not built for', () => {
    expect(projectMismatch('project-a', { GCLOUD_PROJECT: 'project-b' })).not.toBeNull();
  });

  it('accepts the matching project, the emulator, demo projects and an unknown runtime', () => {
    expect(projectMismatch('project-a', { GCLOUD_PROJECT: 'project-a' })).toBeNull();
    expect(
      projectMismatch('project-a', { GCLOUD_PROJECT: 'project-b', FUNCTIONS_EMULATOR: 'true' }),
    ).toBeNull();
    expect(projectMismatch('project-a', { GCLOUD_PROJECT: 'demo-anything' })).toBeNull();
    expect(projectMismatch('project-a', {})).toBeNull();
  });
});
