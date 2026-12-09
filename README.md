# shift-grid

A shift-rotation app for small communities and teams. It was built first for a village's guard-duty rotation, and it's generic by design.
Admins set up shifts, rules and periods. Members pick their own shifts within the rules, swap them and get reminders.
Whatever nobody picks, the admin fills with the system's help.

The app is a Hebrew, right-to-left PWA (phone first, desktop supported) on Firebase.

<p>
  <img src="docs/screenshots/member-home.png" alt="Member home: one more shift is still needed" width="260">
  <img src="docs/screenshots/board.png" alt="The period board, where members pick open shifts" width="260">
  <img src="docs/screenshots/member-home-dark.png" alt="A member who has completed their shifts, in dark mode" width="260">
</p>

<img src="docs/screenshots/admin-period.png" alt="The admin's period page on desktop: counts, who hasn't completed, and the week grid">

<sub>The current app on the Firebase emulators. The organization and the people are invented.</sub>

## Features
- **Many organizations, fully isolated.** Every document lives under its organization, and members see only the organizations they belong to.
- **Picking rules the admin sets:** minimums and maximums per shift category, rest hours between shifts, no two nights in a row, Shabbat and holidays, qualifications and per-member exemptions. A blocked pick always says why.
- **Allocation methods per stage:** first come first served, turns in rounds, preferences with auto-assign (a MILP solver, HiGHS), or the admin assigns. Stages run in order.
- **Swaps and giveaways** between members, with optional admin approval.
- **Reminders** by Web Push and email, a personal calendar feed (ICS) and "add to calendar" on each shift.
- **Admin tools:** the gaps in a period, who still misses a minimum, auto-fill, reports and an audit log.
- **Safe by construction:** the client never writes to Firestore. Every write goes through a Cloud Function that checks membership, role, App Check and rate limits.
- **Accessible:** real buttons, visible focus, 44px touch targets, never colour alone, light and dark themes, gender-neutral Hebrew copy.

## How it's built
| Folder | What |
|---|---|
| `packages/rules` | The rules engine: pure TypeScript, no I/O. The browser uses it to explain, the server to enforce, the solver as constraints. |
| `web` | The PWA: React, TypeScript, Vite, Mantine, TanStack Query. Reads Firestore with listeners; writes only through callables. |
| `functions` | Cloud Functions (2nd gen): callables, a scheduled dispatcher (reminders, stage windows, holidays, a nightly integrity check), the calendar feed and email. |
| `e2e` | Playwright end-to-end tests against the Firebase emulators, at 390×844 and 1440×1000, light and dark. |
| `docs` | [`OVERVIEW.md`](docs/OVERVIEW.md) — how the app works: principles, concepts, rules, stages and architecture — and the README screenshots. |

Code-quality rules are in [`AGENTS.md`](AGENTS.md).

## Run it locally
Requirements:
- Node 24 (24.12 or later) and npm 11
- JDK 21+ for the Firebase emulators
- [gitleaks](https://github.com/gitleaks/gitleaks) for the pre-commit hook

Then install:

```bash
npm install
```

`npm install` creates `config/firebase-web.local.json` from the emulator example, so local work needs nothing else.

| Command | What |
|---|---|
| `npm run emulators` | the Firebase emulators (project `demo-shift-grid`) |
| `VITE_USE_EMULATORS=true npm run dev --workspace @shift-grid/web` | the web app against the emulators |
| `npm run verify` | format, lint, typecheck, unit and emulator tests, and the repo checks |
| `npx playwright install chromium`, then `npm run test:e2e` | the end-to-end suite |

## Deploy your own copy
1. Create a Firebase project on the Blaze plan. Its region is permanent; the code uses `me-west1`, set in `web/src/config.ts` and `functions/src/config.ts`.
2. Enable Google sign-in, Firestore (Standard edition, `(default)` database), Hosting and Cloud Messaging.
3. Fill `config/firebase-web.local.json` (gitignored) with your web app's config, your site origin and your Web Push (VAPID) public key.
4. Create `.firebaserc` (also gitignored) with your project under the alias `staging`. Then map the `app` hosting target to your site:
   ```bash
   npx firebase target:apply hosting app <your-site> --project staging
   ```
5. Set the functions secret `MAIL_ENCRYPTION_KEY` (32 random bytes, base64):
   ```bash
   npx firebase functions:secrets:set MAIL_ENCRYPTION_KEY --project staging
   ```
6. Optional but recommended: register App Check (reCAPTCHA Enterprise) for your site and build with `VITE_APPCHECK_SITE_KEY`. Also restrict the browser API key to your site.
7. Deploy in this order:
   ```bash
   npx firebase deploy --project staging --only firestore
   npx firebase deploy --project staging --only functions
   npx firebase deploy --project staging --only hosting
   ```
   The predeploy step refuses to build while the local config still holds the emulator example.
8. Make yourself the platform admin. In the Firestore console, add a document `platformAdmins/{your-uid}` with `{ "v": 1, "addedAt": <timestamp> }`. The platform admin creates organizations and invites each one's first admin.

## License
MIT — see [`LICENSE`](LICENSE). The holiday module uses `@hebcal/core` (GPL-2.0) on the server only, as an installed dependency; it isn't part of this repository's code. Distributing a bundle of `functions/` would bring that bundle under the GPL.
