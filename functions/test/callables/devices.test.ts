// A user's devices for push notifications: registered under the caller, at most
// ten, and handed to the last user of a shared browser. Runs with `npm run test:emulator`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createWorld, type Who, type World } from './world.ts';

let world: World;

beforeAll(async () => {
  world = await createWorld();
});

afterAll(() => world.close());

describe('registerDevice and unregisterDevice', () => {
  const register = (who: Who, deviceId: string, installationId = `fid-${deviceId}`) =>
    world.call('registerDevice', who, { input: { deviceId, installationId, platform: 'ios' } });
  const deviceIds = async (who: Who): Promise<string[]> =>
    (await world.db.collection(`users/${who.uid}/devices`).get()).docs.map((doc) => doc.id).sort();

  it('stores the device under the caller and refreshes it on the next visit', async () => {
    const eve = world.user('eve');
    expect(await register(eve, 'eve-device-1')).toEqual({ ok: true });
    const first = await world.db.doc(`users/${eve.uid}/devices/eve-device-1`).get();
    expect(await register(eve, 'eve-device-1', 'fid-renewed')).toEqual({ ok: true });
    const second = await world.db.doc(`users/${eve.uid}/devices/eve-device-1`).get();
    expect(second.get('installationId')).toBe('fid-renewed');
    expect(second.get('createdAt')).toEqual(first.get('createdAt'));
    const seenAt = (snap: FirebaseFirestore.DocumentSnapshot): number =>
      (snap.get('lastSeenAt') as FirebaseFirestore.Timestamp).toMillis();
    expect(seenAt(second)).toBeGreaterThan(seenAt(first));
  });

  it('keeps at most ten devices, dropping the least recently seen', async () => {
    const fay = world.user('fay');
    for (let index = 0; index < 11; index += 1)
      await register(fay, `fay-device-${String(index).padStart(2, '0')}`);
    const ids = await deviceIds(fay);
    expect(ids).toHaveLength(10);
    expect(ids).not.toContain('fay-device-00');
  });

  it('removes only the caller own device on sign-out', async () => {
    const gil = world.user('gil');
    const hal = world.user('hal');
    await register(gil, 'shared-device');
    await register(hal, 'shared-device', 'fid-another-browser');
    // The same device ID under two users: each register writes under its caller only.
    expect(await deviceIds(gil)).toEqual(['shared-device']);
    expect(
      await world.call('unregisterDevice', gil, { input: { deviceId: 'shared-device' } }),
    ).toEqual({ ok: true });
    expect(await deviceIds(gil)).toEqual([]);
    expect(await deviceIds(hal)).toEqual(['shared-device']);
  });

  it('gives a shared browser to the last user only, even if the previous one never unregistered', async () => {
    const jon = world.user('jon');
    const kim = world.user('kim');
    await register(jon, 'jon-device-1', 'fid-shared-browser');
    await register(kim, 'kim-device-1', 'fid-shared-browser');
    expect(await deviceIds(jon)).toEqual([]);
    expect(await deviceIds(kim)).toEqual(['kim-device-1']);
  });

  it('refuses a malformed installation ID', async () => {
    const answer = await register(world.user('ida'), 'ida-device-1', 'bad id');
    expect(answer).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });
});
