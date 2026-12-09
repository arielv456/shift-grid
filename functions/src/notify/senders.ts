// The real senders behind the outbox: FCM web push to each Firebase Installation ID, and email:
// from an org's own Gmail account, else from the system account, which stays off until its
// secrets are set: a function bound to a missing secret fails to deploy.
import { getMessaging, type Message } from 'firebase-admin/messaging';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { SITE_ORIGIN } from '../config.ts';
import { adminApp } from '../lib/admin-app.ts';
import { mailDeps } from '../email/mail-deps.ts';
import type { NotifyDeps, PushMessage, PushOutcome } from './deliver.ts';

/** FCM accepts at most 500 messages per call. */
const FCM_BATCH = 500;
/** Seconds a push is kept for a phone that is offline; a later one is about a later change. */
const PUSH_TTL_SECONDS = 24 * 60 * 60;
/** FCM's answers for a device it no longer knows: by registration token, and by installation ID. */
const UNREGISTERED: ReadonlySet<string> = new Set([
  'messaging/registration-token-not-registered',
  'messaging/installation-id-not-registered',
]);

/** A visible payload (iOS needs one per push) that opens the screen the event is about. */
export function buildPush(message: PushMessage): Message {
  return {
    fid: message.installationId,
    notification: { title: message.title, body: message.body },
    webpush: {
      headers: { Urgency: 'high', TTL: String(PUSH_TTL_SECONDS) },
      fcmOptions: { link: message.link },
    },
  };
}

type FcmReply = { status: number; data?: unknown };

/** The part of FCM's answer for one message that decides its outcome; `httpResponse` is FCM's raw reply. */
type FcmAnswer = {
  success: boolean;
  error?: { code: string; message: string; httpResponse?: FcmReply };
};

/** The fields of FCM's error body that tell its causes apart; the body names no installation ID. */
const fcmErrorBody = z.object({
  error: z.object({
    status: z.string().optional(),
    details: z.array(z.object({ errorCode: z.string().optional() }).loose()).optional(),
  }),
});

/** The admin SDK reports "never registered" and "push endpoint gone" alike for an installation ID. */
function fcmDetails(httpResponse: FcmReply | undefined) {
  const body = fcmErrorBody.safeParse(httpResponse?.data);
  return {
    httpStatus: httpResponse?.status ?? null,
    fcmStatus: body.success ? (body.data.error.status ?? null) : null,
    fcmErrorCodes: body.success ? (body.data.error.details ?? []).map((d) => d.errorCode) : [],
  };
}

export function outcomeOf(response: FcmAnswer): PushOutcome {
  if (response.success) return 'sent';
  const code = response.error?.code ?? 'unknown';
  // A refused push is logged with FCM's reason (never the installation ID), so it can be fixed.
  const details = { code, reason: response.error?.message ?? null };
  const raw = fcmDetails(response.error?.httpResponse);
  const isUnregistered = UNREGISTERED.has(code);
  logger.warn(isUnregistered ? 'push target unknown to FCM' : 'push refused by FCM', {
    ...details,
    ...raw,
  });
  return isUnregistered ? 'unregistered' : 'failed';
}

async function sendPush(messages: PushMessage[]): Promise<PushOutcome[]> {
  const messaging = getMessaging(adminApp());
  const outcomes: PushOutcome[] = [];
  for (let start = 0; start < messages.length; start += FCM_BATCH) {
    const batch = messages.slice(start, start + FCM_BATCH).map(buildPush);
    const answer = await messaging.sendEach(batch);
    outcomes.push(...answer.responses.map(outcomeOf));
  }
  return outcomes;
}

export const notifyDeps = (): NotifyDeps => ({
  sendPush,
  sendEmail: null,
  mail: mailDeps(),
  siteOrigin: SITE_ORIGIN,
});
