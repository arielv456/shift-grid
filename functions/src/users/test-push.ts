// "send a test notification" in the profile's device row. It reaches only a device registered
// under the caller (the earlier test page took any installation ID), waits a few seconds so the app can be put in
// the background first, and has its own small rate limit. The text is fixed and names nobody.
import { parseDevice } from '@shift-grid/rules';
import { z } from 'zod';
import { SITE_ORIGIN } from '../config.ts';
import he from '../i18n/he.json';
import { withUser, type Answer, type UserContext } from '../lib/callable.ts';
import { TEST_PUSH_LIMIT } from '../lib/rate-limit.ts';

/** Time to close the app or lock the phone, so the notification shows as a real one would. */
export const TEST_PUSH_DELAY_MS = 10_000;

export type TestPushCode = 'NO_DEVICE' | 'PUSH_FAILED';

export const sendTestPush = withUser({
  input: z.object({ deviceId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) }),
  rateLimit: TEST_PUSH_LIMIT,
  handler: (context, input) => send(context, input.deviceId),
});

async function send(
  { caller, deps }: UserContext,
  deviceId: string,
): Promise<Answer<object, TestPushCode>> {
  const ref = deps.db.doc(`users/${caller.uid}/devices/${deviceId}`);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, code: 'NO_DEVICE' };
  const { installationId } = parseDevice(snap.data());
  await deps.wait(TEST_PUSH_DELAY_MS);
  const message = { installationId, ...he.push.test, link: SITE_ORIGIN };
  const [outcome] = await deps.sendPush([message]);
  if (outcome === 'sent') return { ok: true };
  // A browser that dropped its registration gets nothing more; turning reminders on again registers anew.
  if (outcome === 'unregistered') await ref.delete();
  return { ok: false, code: outcome === 'unregistered' ? 'NO_DEVICE' : 'PUSH_FAILED' };
}
