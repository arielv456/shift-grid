// Pure parsing of the functions deployment config. The values themselves live in config.ts.
import { z } from 'zod';

export type FunctionsConfigDefaults = {
  siteOrigin: string;
  firestoreDatabaseId: string;
  projectId: string;
};

export type FunctionsConfig = {
  siteOrigin: string;
  firestoreDatabaseId: string;
  /** The Firebase project this bundle was built for. */
  builtForProject: string;
  /** True when the build has an App Check key: callables then refuse requests without a valid token. */
  isAppCheckEnforced: boolean;
};

// An unset CI variable arrives as an empty string; treat it as "not given".
const optionalText = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().min(1).optional(),
);

/** Parses the build-time `VITE_*` values over the defaults. */
export function parseFunctionsConfig(
  env: Record<string, unknown>,
  defaults: FunctionsConfigDefaults,
): FunctionsConfig {
  const parsed = envSchema.parse(env);
  const builtForProject = parsed.VITE_FIREBASE_PROJECT_ID ?? defaults.projectId;
  const hasAppCheckKey = parsed.VITE_APPCHECK_SITE_KEY !== undefined;
  if (!hasAppCheckKey) requireNoAppCheck(builtForProject, defaults);
  return {
    siteOrigin: parsed.VITE_SITE_ORIGIN ?? defaults.siteOrigin,
    firestoreDatabaseId: parsed.VITE_FIRESTORE_DATABASE_ID ?? defaults.firestoreDatabaseId,
    builtForProject,
    isAppCheckEnforced: hasAppCheckKey,
  };
}

/**
 * Only the default (staging) project and local `demo-` projects may run without App Check.
 * Any other build without the key fails here, at build time, instead of quietly accepting every client.
 */
function requireNoAppCheck(builtForProject: string, defaults: FunctionsConfigDefaults): void {
  if (builtForProject === defaults.projectId || builtForProject.startsWith('demo-')) return;
  throw new Error('VITE_APPCHECK_SITE_KEY is required when building for this project.');
}

const envSchema = z.object({
  VITE_SITE_ORIGIN: optionalText.pipe(z.url().optional()),
  VITE_FIRESTORE_DATABASE_ID: optionalText,
  VITE_FIREBASE_PROJECT_ID: optionalText,
  VITE_APPCHECK_SITE_KEY: optionalText,
});

/**
 * A bundle built for one project must not run in another: its site origin and database ID are baked in,
 * so a staging build in prod would send staging links.
 * Returns the problem, or null when the runtime project matches, is unknown (unit tests), or is local.
 */
export function projectMismatch(
  builtForProject: string,
  runtime: { GCLOUD_PROJECT?: string | undefined; FUNCTIONS_EMULATOR?: string | undefined },
): string | null {
  const running = runtime.GCLOUD_PROJECT;
  if (!running || runtime.FUNCTIONS_EMULATOR === 'true' || running.startsWith('demo-')) return null;
  if (running === builtForProject) return null;
  return `This functions bundle was built for another project than the one it runs in. Rebuild with the VITE_* values of the target project.`;
}
