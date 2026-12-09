// Keeps an open app on the newest deploy. The worker takes over as soon as it is installed
// (sw.ts); this page then reloads itself once, and looks for a new worker whenever the app comes back
// to the foreground, since an installed app that only goes to the background never navigates again.

const SERVICE_WORKER_URL = '/sw.js';

type Registration = { update: () => Promise<unknown> };

export type UpdateEnvironment = {
  /** Whether a worker already controlled this page when it loaded. */
  hasController: boolean;
  onControllerChange: (listener: () => void) => void;
  onForeground: (listener: () => void) => void;
  register: () => Promise<Registration>;
  reload: () => void;
};

export async function keepAppUpdated(env: UpdateEnvironment): Promise<void> {
  // A first visit has no worker yet: the first one claiming the page is not a new version.
  let hasController = env.hasController;
  let isReloading = false;
  env.onControllerChange(() => {
    if (hasController && !isReloading) {
      isReloading = true;
      env.reload();
    }
    hasController = true;
  });
  const registration = await env.register();
  env.onForeground(() => {
    // Offline is normal for a phone; the next return to the foreground checks again.
    registration.update().catch(() => undefined);
  });
}

function onForeground(listener: () => void): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') listener();
  });
}

function browserEnvironment(container: ServiceWorkerContainer): UpdateEnvironment {
  return {
    hasController: container.controller !== null,
    onControllerChange: (listener) => {
      container.addEventListener('controllerchange', listener);
    },
    onForeground,
    register: () => container.register(SERVICE_WORKER_URL, { scope: '/' }),
    reload: () => {
      window.location.reload();
    },
  };
}

/** Registers the one worker after the page has loaded, so it does not compete with first paint. */
export function startAppUpdates(): void {
  if (!('serviceWorker' in navigator)) return;
  const container = navigator.serviceWorker;
  window.addEventListener('load', () => {
    void keepAppUpdated(browserEnvironment(container));
  });
}
