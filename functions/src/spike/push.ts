// Test notification (staging only): sends one fixed test notification to the installation the caller names, after a
// short delay so the app can be closed first. Signed-in callers only; the target is not tied to the
// caller, which is harmless here (fixed text, unguessable IDs) but not a pattern for real notifications.
// Not exported from index.ts until a real-phone test needs it: any Google account could otherwise hold
// instances busy. When wired it runs on one instance with a few concurrent calls at most.
// Real notifications go through the outbox and dispatcher.
import '../global-options.ts';
import { getMessaging, type Message } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { z } from 'zod';
import { adminApp } from '../lib/admin-app.ts';
import { SITE_ORIGIN } from '../config.ts';
import he from '../i18n/he.json';

const MAX_DELAY_SECONDS = 60;
const testPushInput = z.object({
  installationId: z.string().min(8).max(256),
  delaySeconds: z.number().int().min(0).max(MAX_DELAY_SECONDS),
});

export type TestPushResult = { ok: true } | { ok: false; code: 'SEND_FAILED' };
export type TestPushDeps = {
  send: (message: Message) => Promise<unknown>;
  wait: (ms: number) => Promise<void>;
};

/** The notification: a visible payload (iOS requires one per push) that opens the site. No names. */
export function buildTestPush(installationId: string, siteOrigin: string): Message {
  return {
    fid: installationId,
    notification: { title: he.push.test.title, body: he.push.test.body },
    webpush: { headers: { Urgency: 'high', TTL: '300' }, fcmOptions: { link: siteOrigin } },
  };
}

export async function handleTestPush(
  request: { auth?: { uid: string } | undefined; data: unknown },
  deps: TestPushDeps,
): Promise<TestPushResult> {
  if (!request.auth) throw new HttpsError('unauthenticated', 'UNAUTHENTICATED');
  const input = testPushInput.safeParse(request.data);
  if (!input.success) throw new HttpsError('invalid-argument', 'INVALID_INPUT');

  await deps.wait(input.data.delaySeconds * 1000);
  return sendTestPush(deps, input.data.installationId, request.auth.uid);
}

async function sendTestPush(
  deps: TestPushDeps,
  installationId: string,
  uid: string,
): Promise<TestPushResult> {
  try {
    await deps.send(buildTestPush(installationId, SITE_ORIGIN));
    return { ok: true };
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
    logger.warn('spike test push failed', { uid, code });
    return { ok: false, code: 'SEND_FAILED' };
  }
}

// A spike must not be able to cost money: one instance, a handful of waiting calls.
const SPIKE_LIMITS = { timeoutSeconds: MAX_DELAY_SECONDS * 2, maxInstances: 1, concurrency: 5 };

export const spikeSendTestPush = onCall(SPIKE_LIMITS, (request) => {
  return handleTestPush(request, {
    send: (message) => getMessaging(adminApp()).send(message),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
});
