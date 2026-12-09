// The profile's "send a test notification" reaches only the caller's own registered device, after
// the short delay, and at most 3 times in 10 minutes. Runs with `npm run test:emulator`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PushOutcome } from '../../src/notify/channels.ts';
import { TEST_PUSH_DELAY_MS } from '../../src/users/test-push.ts';
import { createWorld, type Who, type World } from './world.ts';

let world: World;
const waits: number[] = [];
let nextOutcome: PushOutcome = 'sent';

beforeAll(async () => {
  world = await createWorld({
    wait: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  });
  const recordingSend = world.deps.sendPush;
  world.deps.sendPush = async (messages) => {
    await recordingSend(messages);
    return messages.map(() => nextOutcome);
  };
});

afterAll(() => world.close());

const register = (who: Who, deviceId: string) =>
  world.call('registerDevice', who, {
    input: { deviceId, installationId: `fid-${deviceId}`, platform: 'android' },
  });
const test = (who: Who, deviceId: string) =>
  world.call('sendTestPush', who, { input: { deviceId } });

describe('sendTestPush', () => {
  it('sends a fixed notification to the caller own device after the delay', async () => {
    const ava = world.user('ava');
    await register(ava, 'ava-device-1');
    expect(await test(ava, 'ava-device-1')).toEqual({ ok: true });
    expect(waits.at(-1)).toBe(TEST_PUSH_DELAY_MS);
    expect(world.sentPushes.at(-1)).toMatchObject({
      installationId: 'fid-ava-device-1',
      title: 'בדיקת התראות',
    });
  });

  it('refuses a device registered under someone else, sending nothing', async () => {
    const ben = world.user('ben');
    const cal = world.user('cal');
    await register(ben, 'ben-device-1');
    const sentBefore = world.sentPushes.length;
    expect(await test(cal, 'ben-device-1')).toEqual({ ok: false, code: 'NO_DEVICE' });
    expect(world.sentPushes).toHaveLength(sentBefore);
  });

  it('forgets a device whose browser dropped its registration', async () => {
    const dan = world.user('dan');
    await register(dan, 'dan-device-1');
    nextOutcome = 'unregistered';
    expect(await test(dan, 'dan-device-1')).toEqual({ ok: false, code: 'NO_DEVICE' });
    nextOutcome = 'sent';
    expect((await world.db.doc(`users/${dan.uid}/devices/dan-device-1`).get()).exists).toBe(false);
  });

  it('reports a failed send', async () => {
    const eli = world.user('eli');
    await register(eli, 'eli-device-1');
    nextOutcome = 'failed';
    expect(await test(eli, 'eli-device-1')).toEqual({ ok: false, code: 'PUSH_FAILED' });
    nextOutcome = 'sent';
  });

  it('refuses a fourth test within 10 minutes', async () => {
    const fia = world.user('fia');
    await register(fia, 'fia-device-1');
    for (let index = 0; index < 3; index += 1)
      expect(await test(fia, 'fia-device-1')).toEqual({ ok: true });
    expect(await test(fia, 'fia-device-1')).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
  });
});
