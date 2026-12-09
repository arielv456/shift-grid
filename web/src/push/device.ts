// This browser as one of the user's devices: a random ID kept on the device, sent with the FCM
// installation ID to `registerDevice`, and removed with `unregisterDevice` on sign-out, so a phone handed to
// someone else stops getting the previous user's notifications.
import { call, type Answer } from '../api/call.ts';
import { startOverNextTime } from './start-over.ts';

const DEVICE_KEY = 'sg.deviceId';
/** 16 random bytes as base64url: 22 characters, inside the server's 8–64 limit. */
const DEVICE_ID_BYTES = 16;

type Platform = 'ios' | 'android' | 'desktop';

function newDeviceId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(DEVICE_ID_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

function storedDeviceId(): string | null {
  try {
    return localStorage.getItem(DEVICE_KEY);
  } catch {
    // Storage can be off (private mode); the device then registers anew each time.
    return null;
  }
}

function deviceId(): string {
  const stored = storedDeviceId();
  if (stored !== null) return stored;
  const created = newDeviceId();
  try {
    localStorage.setItem(DEVICE_KEY, created);
  } catch {
    // As above: without storage the ID lasts this page only.
  }
  return created;
}

function platform(): Platform {
  const agent = navigator.userAgent;
  if (
    /iPad|iPhone|iPod/.test(agent) ||
    (agent.includes('Macintosh') && navigator.maxTouchPoints > 1)
  ) {
    return 'ios';
  }
  return agent.includes('Android') ? 'android' : 'desktop';
}

/** Records this device for the signed-in user. */
export function registerThisDevice(installationId: string): Promise<Answer> {
  return call<Answer>('registerDevice', {
    deviceId: deviceId(),
    installationId,
    platform: platform(),
  });
}

/** Forgets this device for the signed-in user; a device that never registered has nothing to remove. */
export async function unregisterThisDevice(): Promise<void> {
  const id = storedDeviceId();
  if (id === null) return;
  // `call` never throws; a failure here leaves the record for the server to drop when FCM reports the
  // installation gone, and must not keep the user from signing out.
  await call<Answer>('unregisterDevice', { deviceId: id });
}

export type TestPushAnswer = Answer<object, 'NO_DEVICE' | 'PUSH_FAILED'>;

/**
 * Asks the server for a test notification to this device; it arrives a few seconds later.
 * NO_DEVICE means FCM forgot this browser, so its next registration starts over.
 */
export async function sendTestPushHere(): Promise<TestPushAnswer> {
  const answer = await call<TestPushAnswer>('sendTestPush', { deviceId: deviceId() });
  if (!answer.ok && answer.code === 'NO_DEVICE') startOverNextTime();
  return answer;
}
