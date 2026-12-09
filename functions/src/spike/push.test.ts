import type { Message } from 'firebase-admin/messaging';
import { describe, expect, it } from 'vitest';
import { buildTestPush, handleTestPush } from './push.ts';

const INSTALLATION = 'installation-0123456789';
const signedIn = { uid: 'user-1' };

function deps(send: (message: Message) => Promise<unknown> = () => Promise.resolve('id')): {
  sent: Message[];
  waited: number[];
  send: (message: Message) => Promise<unknown>;
  wait: (ms: number) => Promise<void>;
} {
  const sent: Message[] = [];
  const waited: number[] = [];
  return {
    sent,
    waited,
    send: (message) => {
      sent.push(message);
      return send(message);
    },
    wait: (ms) => {
      waited.push(ms);
      return Promise.resolve();
    },
  };
}

describe('spike test push', () => {
  it('refuses a caller who is not signed in', async () => {
    const d = deps();
    await expect(
      handleTestPush({ data: { installationId: INSTALLATION, delaySeconds: 0 } }, d),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
    expect(d.sent).toEqual([]);
  });

  it('refuses a missing installation ID and a delay longer than a minute', async () => {
    const d = deps();
    await expect(
      handleTestPush({ auth: signedIn, data: { delaySeconds: 5 } }, d),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      handleTestPush(
        { auth: signedIn, data: { installationId: INSTALLATION, delaySeconds: 600 } },
        d,
      ),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(d.sent).toEqual([]);
  });

  it('waits the requested delay, then sends one visible notification to that device', async () => {
    const d = deps();
    const result = await handleTestPush(
      { auth: signedIn, data: { installationId: INSTALLATION, delaySeconds: 30 } },
      d,
    );
    expect(result).toEqual({ ok: true });
    expect(d.waited).toEqual([30_000]);
    expect(d.sent).toHaveLength(1);
    expect(d.sent[0]).toMatchObject({ fid: INSTALLATION });
    expect(d.sent[0]?.notification?.title).toBeTruthy();
  });

  it('answers SEND_FAILED when FCM rejects the installation, without throwing', async () => {
    const d = deps(() => Promise.reject(new Error('not registered')));
    const result = await handleTestPush(
      { auth: signedIn, data: { installationId: INSTALLATION, delaySeconds: 0 } },
      d,
    );
    expect(result).toEqual({ ok: false, code: 'SEND_FAILED' });
  });

  it('builds a notification that opens the site and carries no data about people', () => {
    const message = buildTestPush(INSTALLATION, 'https://app.example.test');
    expect(message).toMatchObject({
      webpush: { fcmOptions: { link: 'https://app.example.test' } },
    });
    expect(Object.keys(message)).toEqual(['fid', 'notification', 'webpush']);
  });
});
