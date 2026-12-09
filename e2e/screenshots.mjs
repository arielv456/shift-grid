#!/usr/bin/env node
// npm run screenshots -- <screen>/<NN>-<state>=<route> [...]     e.g. M01-Auth/01-sign-in=/
// Screenshots of the running app at 390×844 and 1440×1000, light and dark, saved as
// e2e/screenshots/<screen>/<device>-<NN>-<state>-<theme>.png.
// Starts the web dev server against the emulators unless BASE_URL is set.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(fileURLToPath(import.meta.url), '..', 'screenshots');
const VIEWPORTS = { mobile: { width: 390, height: 844 }, desktop: { width: 1440, height: 1000 } };
const THEMES = ['light', 'dark'];
const ARG_RE = /^([A-Z]\d\d-[A-Za-z]+)\/(\d\d-[a-z0-9-]+)=(\/.*)$/;
const routes = process.argv.slice(2).map((arg) => {
  const match = ARG_RE.exec(arg);
  if (!match) {
    console.error(`Bad argument "${arg}". Usage: npm run screenshots -- M01-Auth/01-sign-in=/`);
    process.exit(1);
  }
  const [, screen, state, route] = match;
  return { name: screen, state, route };
});
if (!routes.length) {
  console.error('Usage: npm run screenshots -- <screen>/<NN>-<state>=<route> [...]');
  process.exit(1);
}

async function waitFor(url, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Server not up yet; retry.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Dev server did not start at ${url}`);
}

let server;
let baseUrl = process.env.BASE_URL;
if (!baseUrl) {
  baseUrl = 'http://localhost:5174';
  server = spawn(
    'npm',
    ['run', 'dev', '--workspace', '@shift-grid/web', '--', '--port', '5174', '--strictPort'],
    {
      env: { ...process.env, VITE_USE_EMULATORS: 'true' },
      stdio: 'ignore',
    },
  );
  await waitFor(baseUrl);
}

const browser = await chromium.launch();
try {
  for (const { name, state, route } of routes) {
    mkdirSync(join(OUT, name), { recursive: true });
    for (const [device, viewport] of Object.entries(VIEWPORTS)) {
      for (const colorScheme of THEMES) {
        const page = await browser.newPage({ viewport, colorScheme });
        await page.goto(new URL(route, baseUrl).toString(), { waitUntil: 'networkidle' });
        const file = join(OUT, name, `${device}-${state}-${colorScheme}.png`);
        await page.screenshot({ path: file, fullPage: device === 'desktop' });
        console.log(file);
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
  server?.kill();
}
