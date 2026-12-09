// Whether this browser can receive push right now, and if not, what is missing.

export type PushSupport = 'unsupported' | 'needsInstall' | 'oldIos' | 'missingKey' | 'ready';

export type PushEnvironment = {
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  /** iPhone or iPad: web push exists only for a site added to the Home Screen (iOS 16.4+). */
  isIos: boolean;
  /** Opened from the Home Screen (display-mode: standalone). */
  isStandalone: boolean;
  hasVapidKey: boolean;
};

export function pushSupport(env: PushEnvironment): PushSupport {
  if (env.isIos && !env.isStandalone) return 'needsInstall';
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) {
    // Installed on an iPhone yet without push: iOS is older than 16.4, and an update is the fix.
    return env.isIos ? 'oldIos' : 'unsupported';
  }
  if (!env.hasVapidKey) return 'missingKey';
  return 'ready';
}
