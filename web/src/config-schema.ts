// Pure parsing of the web deployment config. The values themselves live in config.ts.
import { z } from 'zod';

export type WebConfigDefaults = {
  apiKey: string;
  projectId: string;
  appId: string;
  messagingSenderId: string;
  siteOrigin: string;
  functionsRegion: string;
  firestoreDatabaseId: string;
  /** FCM Web Push public key; empty until the key pair is created in the console. */
  vapidKey: string;
};

export type WebConfig = {
  siteOrigin: string;
  functionsRegion: string;
  firestoreDatabaseId: string;
  appCheckSiteKey: string | undefined;
  fcmVapidKey: string | undefined;
  useEmulators: boolean;
  /** Spike and design-demo pages: only against the emulators or in a build for the default (staging) project. */
  hasSpikePages: boolean;
  firebaseOptions: {
    apiKey: string;
    projectId: string;
    appId: string;
    messagingSenderId: string;
    authDomain: string;
  };
};

type Env = Record<string, unknown>;

/** Parses Vite env over the defaults; `authDomain` is always the site's own host. */
export function parseWebConfig(env: Env, defaults: WebConfigDefaults): WebConfig {
  const parsed = envSchema(defaults).parse(env);
  // The defaults describe one project (staging). Its Web Push key is permanent and per project, so it
  // is a fallback only for that project: a build for another project never borrows it.
  const isDefaultProject = parsed.VITE_FIREBASE_PROJECT_ID === defaults.projectId;
  const defaultVapidKey = isDefaultProject && defaults.vapidKey ? defaults.vapidKey : undefined;
  const useEmulators = parsed.VITE_USE_EMULATORS === 'true';
  return {
    ...placesOf(parsed),
    appCheckSiteKey: parsed.VITE_APPCHECK_SITE_KEY,
    fcmVapidKey: parsed.VITE_FCM_VAPID_KEY ?? defaultVapidKey,
    useEmulators,
    hasSpikePages: useEmulators || isDefaultProject,
    firebaseOptions: firebaseOptionsOf(parsed),
  };
}

type Parsed = z.infer<ReturnType<typeof envSchema>>;

const placesOf = (parsed: Parsed) => ({
  siteOrigin: parsed.VITE_SITE_ORIGIN,
  functionsRegion: parsed.VITE_FUNCTIONS_REGION,
  firestoreDatabaseId: parsed.VITE_FIRESTORE_DATABASE_ID,
});

const envSchema = (defaults: WebConfigDefaults) =>
  z.object({
    VITE_FIREBASE_API_KEY: z.string().min(1).default(defaults.apiKey),
    VITE_FIREBASE_PROJECT_ID: z.string().min(1).default(defaults.projectId),
    VITE_FIREBASE_APP_ID: z.string().min(1).default(defaults.appId),
    VITE_FIREBASE_MESSAGING_SENDER_ID: z.string().min(1).default(defaults.messagingSenderId),
    VITE_SITE_ORIGIN: z.url().default(defaults.siteOrigin),
    VITE_FUNCTIONS_REGION: z.string().min(1).default(defaults.functionsRegion),
    VITE_FIRESTORE_DATABASE_ID: z.string().min(1).default(defaults.firestoreDatabaseId),
    VITE_APPCHECK_SITE_KEY: z.string().min(1).optional(),
    VITE_FCM_VAPID_KEY: z.string().min(1).optional(),
    VITE_USE_EMULATORS: z.enum(['true', 'false']).default('false'),
  });

function firebaseOptionsOf(parsed: Parsed): WebConfig['firebaseOptions'] {
  return {
    apiKey: parsed.VITE_FIREBASE_API_KEY,
    projectId: parsed.VITE_FIREBASE_PROJECT_ID,
    appId: parsed.VITE_FIREBASE_APP_ID,
    messagingSenderId: parsed.VITE_FIREBASE_MESSAGING_SENDER_ID,
    authDomain: new URL(parsed.VITE_SITE_ORIGIN).host,
  };
}
