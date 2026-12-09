// A tap on "turn reminders on", or the first refresh after the server reported this device gone,
// starts this browser over with FCM; any other refresh reuses the cached registration.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { turnOnThisDevice } from './enable-push.ts';
import { startOverNextTime } from './start-over.ts';

const steps: string[] = [];
/** Which Firebase app each push call was given. */
const appsUsed: string[] = [];
let registeredHandler: ((installationId: string) => void) | null = null;

type NamedApp = { name: string };

vi.mock('../firebase.ts', () => ({ app: { name: '[DEFAULT]' }, pushApp: { name: 'push' } }));
vi.mock('../config.ts', () => ({ FCM_VAPID_KEY: 'test-vapid-key' }));
vi.mock('./device.ts', () => ({
  registerThisDevice: (installationId: string) => {
    steps.push(`server:${installationId}`);
    return Promise.resolve({ ok: true });
  },
}));
vi.mock('firebase/installations', () => ({
  getInstallations: (app: NamedApp) => {
    appsUsed.push(`installations:${app.name}`);
    return {};
  },
  deleteInstallations: () => {
    steps.push('deleteInstallation');
    return Promise.resolve();
  },
}));
vi.mock('firebase/messaging', () => ({
  getMessaging: (app: NamedApp) => {
    appsUsed.push(`messaging:${app.name}`);
    return {};
  },
  onRegistered: (_messaging: unknown, handler: (installationId: string) => void) => {
    registeredHandler = handler;
    return () => {
      registeredHandler = null;
    };
  },
  register: () => {
    steps.push('register');
    registeredHandler?.('installation-1');
    return Promise.resolve();
  },
}));

const subscription = {
  unsubscribe: () => {
    steps.push('unsubscribe');
    return Promise.resolve(true);
  },
};

beforeEach(() => {
  steps.length = 0;
  appsUsed.length = 0;
  const serviceWorkerRegistration = {
    pushManager: { getSubscription: () => Promise.resolve(subscription) },
  };
  vi.stubGlobal('navigator', {
    serviceWorker: { ready: Promise.resolve(serviceWorkerRegistration) },
  });
  vi.stubGlobal('Notification', { requestPermission: () => Promise.resolve('granted') });
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('turnOnThisDevice', () => {
  it('starts over with a new push subscription and installation ID before registering, on a tap', async () => {
    await expect(turnOnThisDevice('fresh')).resolves.toBe('on');
    expect(steps).toEqual([
      'unsubscribe',
      'deleteInstallation',
      'register',
      'server:installation-1',
    ]);
  });

  it('reuses the cached registration when it refreshes without a tap', async () => {
    await expect(turnOnThisDevice('reuse')).resolves.toBe('on');
    expect(steps).toEqual(['register', 'server:installation-1']);
  });

  it('starts over on the next refresh after the server reported this device gone, then only once', async () => {
    startOverNextTime();
    await turnOnThisDevice('reuse');
    expect(steps).toEqual([
      'unsubscribe',
      'deleteInstallation',
      'register',
      'server:installation-1',
    ]);
    steps.length = 0;
    await turnOnThisDevice('reuse');
    expect(steps).toEqual(['register', 'server:installation-1']);
  });

  it('registers and starts over on the push app, never on the app the callables use', async () => {
    // firebase-js-sdk#10135: the Functions SDK calls the legacy getToken() on its own app's messaging
    // with every callable, which turns that app's FID registration back into a token.
    await turnOnThisDevice('fresh');
    expect(appsUsed).toEqual(['installations:push', 'messaging:push']);
  });
});
