import { describe, expect, it } from 'vitest';
import { pushSupport, type PushEnvironment } from './push-support.ts';

const capable: PushEnvironment = {
  hasServiceWorker: true,
  hasPushManager: true,
  hasNotification: true,
  isIos: false,
  isStandalone: false,
  hasVapidKey: true,
};

describe('pushSupport', () => {
  it('is ready on a capable browser with the key configured', () => {
    expect(pushSupport(capable)).toBe('ready');
  });

  it('asks an iPhone user to add the site to the Home Screen first', () => {
    const safariTab = { ...capable, isIos: true, hasPushManager: false, hasNotification: false };
    expect(pushSupport(safariTab)).toBe('needsInstall');
    expect(pushSupport({ ...capable, isIos: true, isStandalone: true })).toBe('ready');
  });

  it('tells an installed iPhone app on an iOS version without web push to update iOS', () => {
    const oldIos = { ...capable, isIos: true, isStandalone: true, hasPushManager: false };
    expect(pushSupport(oldIos)).toBe('oldIos');
  });

  it('reports a browser without notifications as unsupported', () => {
    expect(pushSupport({ ...capable, hasNotification: false })).toBe('unsupported');
  });

  it('reports a missing Web Push key separately, so the fix is clear', () => {
    expect(pushSupport({ ...capable, hasVapidKey: false })).toBe('missingKey');
  });
});
