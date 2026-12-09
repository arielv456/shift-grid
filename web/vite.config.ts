import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import he from './src/i18n/he.json';
import { splashCss, splashHtml } from './src/splash.ts';
import { COLORS } from './src/theme/tokens.ts';

// One service worker at scope `/` for both the PWA cache and FCM (src/sw.ts, built to /sw.js);
// manifest id / start_url / scope = `/` — permanent.
export default defineConfig({
  plugins: [
    react(),
    // The sign-in card's look is in the HTML, so the first paint does not wait for the script.
    {
      name: 'sg-splash',
      transformIndexHtml: (html) =>
        html
          .replace('</head>', `<style>${splashCss()}</style></head>`)
          .replace('<div id="root"></div>', `<div id="root">${splashHtml()}</div>`),
    },
    VitePWA({
      registerType: 'prompt',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      scope: '/',
      // Registered by src/sw-update.ts, which also reloads the page onto a new version.
      injectRegister: false,
      manifest: {
        id: '/',
        start_url: '/',
        scope: '/',
        name: he.app.name,
        short_name: he.app.shortName,
        description: he.app.description,
        lang: 'he',
        dir: 'rtl',
        display: 'standalone',
        // The splash and the system bars take the page ground of the light scheme (tokens).
        background_color: COLORS.light.bg,
        theme_color: COLORS.light.bg,
        // Made by scripts/render-icons.mjs from the same tokens.
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      injectManifest: { rollupFormat: 'es' },
    }),
  ],
});
