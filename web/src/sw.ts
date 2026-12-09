/// <reference lib="webworker" />
// The one service worker at scope `/`: the PWA cache and Firebase Cloud Messaging together.
// Push messages carry a `notification` payload, which the Firebase SDK shows by itself while the app is
// closed; that also satisfies iOS, which cancels a subscription whose pushes show nothing.
import { initializeApp } from 'firebase/app';
import { getMessaging } from 'firebase/messaging/sw';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { FIREBASE_OPTIONS, PUSH_APP_NAME } from './config.ts';

declare const self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// SPA navigation falls back to the cached shell, except Firebase's reserved paths and the calendar feed.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/__\//, /^\/cal\//],
  }),
);

// A new worker takes over at once, and sw-update.ts reloads the open page onto it.
self.addEventListener('install', () => {
  void self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// The page's push app: installations are kept per app name, so a refresh the worker makes after
// `pushsubscriptionchange` registers the same installation ID as the page.
getMessaging(initializeApp(FIREBASE_OPTIONS, PUSH_APP_NAME));
