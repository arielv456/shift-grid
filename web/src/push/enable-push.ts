// Asks for the notification permission and registers this device with FCM through the one service worker.
// Registration is by Firebase Installation ID (FID): the SDK delivers it through onRegistered, and the server
// sends to that ID (the older registration-token API is deprecated in both SDKs).
import { deleteInstallations, getInstallations } from 'firebase/installations';
import { getMessaging, onRegistered, register, type Messaging } from 'firebase/messaging';
import { FCM_VAPID_KEY } from '../config.ts';
import { pushApp } from '../firebase.ts';
import { registerThisDevice } from './device.ts';
import { pushSupport, type PushSupport } from './push-support.ts';
import { clearStartOver, isStartOverDue } from './start-over.ts';

const REGISTRATION_TIMEOUT_MS = 20_000;

/**
 * `fresh` (a tap) starts over with FCM; `reuse` (a refresh without a tap) keeps the SDK's cached
 * registration.
 */
export type RegistrationMode = 'fresh' | 'reuse';

export type EnablePushResult =
  { ok: true; installationId: string } | { ok: false; code: 'DENIED' | 'FAILED' };

/** Reads the browser's capabilities. Call it in the browser only. */
export function currentPushSupport(): PushSupport {
  const isIos =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS reports itself as a Mac; a Mac has no touch screen.
    (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
  return pushSupport({
    hasServiceWorker: 'serviceWorker' in navigator,
    hasPushManager: 'PushManager' in window,
    hasNotification: 'Notification' in window,
    isIos,
    isStandalone: window.matchMedia('(display-mode: standalone)').matches,
    hasVapidKey: FCM_VAPID_KEY !== undefined,
  });
}

type Settlers = { resolve: (installationId: string) => void; reject: (error: Error) => void };

/** Registers with FCM and resolves with the installation ID once the SDK reports it. */
function registerDevice(serviceWorkerRegistration: ServiceWorkerRegistration): Promise<string> {
  const messaging = getMessaging(pushApp);
  const options = FCM_VAPID_KEY
    ? { vapidKey: FCM_VAPID_KEY, serviceWorkerRegistration }
    : { serviceWorkerRegistration };
  return new Promise<string>((resolve, reject) => {
    const settle = awaitRegistration(messaging, { resolve, reject });
    register(messaging, options).catch((error: unknown) => {
      settle(error instanceof Error ? error : new Error('FCM registration failed'));
    });
  });
}

/**
 * Settles on the first of: the SDK reports the ID, the registration fails (through the returned
 * function), or the time runs out.
 */
function awaitRegistration(messaging: Messaging, to: Settlers): (outcome: string | Error) => void {
  const settle = (outcome: string | Error): void => {
    clearTimeout(timer);
    stopListening();
    if (outcome instanceof Error) to.reject(outcome);
    else to.resolve(outcome);
  };
  const stopListening = onRegistered(messaging, settle);
  const timer = setTimeout(() => {
    settle(new Error('FCM registration timed out'));
  }, REGISTRATION_TIMEOUT_MS);
  return settle;
}

/**
 * The SDK asks FCM to register only an installation ID it has not registered before, so once
 * FCM forgets an ID, registering again hands back the same dead ID. A new push subscription and a
 * new installation ID make the SDK register with FCM anew.
 */
async function startOver(serviceWorkerRegistration: ServiceWorkerRegistration): Promise<void> {
  const subscription = await serviceWorkerRegistration.pushManager.getSubscription();
  await subscription?.unsubscribe();
  await deleteInstallations(getInstallations(pushApp));
}

/** Registers with FCM, starting over first for a tap or after the server reported this device gone. */
async function registerAs(
  mode: RegistrationMode,
  serviceWorkerRegistration: ServiceWorkerRegistration,
): Promise<string> {
  const isFresh = mode === 'fresh' || isStartOverDue();
  if (isFresh) await startOver(serviceWorkerRegistration);
  const installationId = await registerDevice(serviceWorkerRegistration);
  if (isFresh) clearStartOver();
  return installationId;
}

/** Must run from a tap: iOS shows the permission prompt only in response to a user action. */
export async function enablePush(mode: RegistrationMode = 'reuse'): Promise<EnablePushResult> {
  try {
    if ((await Notification.requestPermission()) !== 'granted') {
      return { ok: false, code: 'DENIED' };
    }
    const serviceWorkerRegistration = await navigator.serviceWorker.ready;
    return { ok: true, installationId: await registerAs(mode, serviceWorkerRegistration) };
  } catch {
    // The reason is not shown to the user; the screen offers to try again.
    return { ok: false, code: 'FAILED' };
  }
}

/** Asks for permission (only if not given yet), then registers this device for the signed-in user. */
export async function turnOnThisDevice(
  mode: RegistrationMode,
): Promise<'on' | 'denied' | 'failed'> {
  const result = await enablePush(mode);
  if (!result.ok) return result.code === 'DENIED' ? 'denied' : 'failed';
  return (await registerThisDevice(result.installationId)).ok ? 'on' : 'failed';
}
