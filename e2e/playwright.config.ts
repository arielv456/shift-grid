// E2E against the Vite dev server wired to the Firebase emulators.
// Viewports: 390×844 and 1440×1000, light and dark, plus a 360px smoke run.
import { defineConfig, devices } from '@playwright/test';

const PORT = 5173;
const viewports = {
  mobile: { width: 390, height: 844 },
  desktop: { width: 1440, height: 1000 },
} as const;
// GitHub's standard runner has 2 CPUs: after the sign-in redirect the dev server and the
// emulators take longer than the default 5 s to show the next page. One retry
// separates a slow runner from a real failure, which fails twice. The long flows (`test.slow()`, 3× the
// test timeout) took up to 1.5 min there even when they passed, so the test timeout doubles as well.
const isCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  forbidOnly: true,
  timeout: isCi ? 60_000 : 30_000,
  expect: { timeout: isCi ? 15_000 : 5_000 },
  retries: isCi ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${String(PORT)}`, trace: 'retain-on-failure' },
  projects: [
    ...(['light', 'dark'] as const).flatMap((colorScheme) =>
      Object.entries(viewports).map(([device, viewport]) => ({
        name: `${device}-${colorScheme}`,
        use: { ...devices['Desktop Chrome'], viewport, colorScheme },
      })),
    ),
    {
      name: 'smoke-360',
      grep: /@smoke/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 } },
    },
  ],
  webServer: [
    {
      // Auth, Firestore and Functions emulators (demo- project: no real project is touched). The functions
      // emulator serves the built bundle, so it is built first; the last emulator to listen is the one waited for.
      // Run from the repo root, where the workspaces are defined.
      command:
        'npm run build --workspace @shift-grid/functions && node scripts/run-emulators.mjs emulators:start --only auth,firestore,functions --project demo-shift-grid',
      cwd: '..',
      port: 5001,
      reuseExistingServer: true,
      timeout: 180_000,
    },
    {
      command: `npm run dev --workspace @shift-grid/web -- --port ${String(PORT)} --strictPort`,
      port: PORT,
      reuseExistingServer: true,
      env: { VITE_USE_EMULATORS: 'true', VITE_FIREBASE_PROJECT_ID: 'demo-shift-grid' },
    },
  ],
});
