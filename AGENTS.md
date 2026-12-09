# AGENTS.md — code-quality rules

> For everyone who writes code in this repo, people and coding agents alike.
> How the app works — [`docs/OVERVIEW.md`](docs/OVERVIEW.md). **What correct code looks like — here.**
> Code, identifiers, comments and docs are English. User-facing text goes only through the translation file (`web/src/i18n/he.json`).

## 0. The command that must pass
`npm run verify` = `format:check` + `lint` (zero warnings) + `typecheck` + `test` + `test:coverage` + `test:emulator` + `check:copy` + `check:third-party` + `check:deps` (dependency allow-list) + `check:licenses`. **No commit unless it passes.**
A pre-commit hook (husky + lint-staged) runs format + lint on changed files and gitleaks on the staged diff; CI runs the full `verify`, the E2E suite and gitleaks.

## 1. Tools
- **Formatter:** Prettier — defaults, `printWidth: 100`, `singleQuote: true`. Don't format by hand.
- **Linter:** ESLint (flat config) + typescript-eslint (**type-aware**, `strictTypeChecked` + `stylisticTypeChecked`), eslint-plugin-react-hooks,
  eslint-plugin-jsx-a11y (`strict`), @vitest/eslint-plugin, eslint-config-prettier.
- **Project rules in ESLint:**
  - `no-restricted-syntax`: calling `logger`/`console` with an `email`, `phone` or `displayName` property → error.
  - `no-restricted-imports`: `packages/rules` imports nothing from `firebase`, `firebase-admin`, `react` or any runtime; `web` never imports `firebase-admin`;
    `web` never calls `setDoc`/`updateDoc`/`addDoc`/`deleteDoc`/`writeBatch`/`runTransaction` (the client never writes).
  - `no-console` (except scripts in `scripts/`).
  - `no-restricted-imports`: `@hebcal/*` only inside `functions/src/holidays/`; the audit module's update API only inside the full-deletion job.
  - Literals of the site origin, region or database ID outside the config modules → error.
- `eslint-disable` only for a single line, with a reason: `// eslint-disable-next-line rule -- why`.

## 2. TypeScript
- `strict: true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`. No `any`; use `unknown` + narrowing.
- No `!` non-null assertions — use `invariant()` (`packages/rules/src/invariant.ts`) with a message.
- Exported functions have explicit types. `type` for data shapes; discriminated unions (`{ ok: true } | { ok: false; code }`) for results.
- Dates: no raw `Date` in logic — only through the time module (`packages/rules/src/time/`). No `new Date()` in `packages/rules`; time arrives as a parameter.

## 3. Structure and dependencies
- `packages/rules` — completely pure: no I/O, no clock, no un-injected randomness. All rules code lives **only** here (UI and server both import it).
- `functions/` — every callable is wrapped in exactly one of `withMember(role)` (active member of an active org, with the role), `withUser()` (signed in, no org yet) or `withPlatformAdmin()`.
  Each also checks App Check, the client build number against `minClientVersion` and the per-user rate limit. Input is validated with **zod** before any logic.
  Every function sets `maxInstances`; region and database ID come from config.
- `web/` — server state through listeners / TanStack Query; never copy server data into local state. No hard-coded design values — tokens only.
- New dependencies only from the allow-list in `scripts/check-deps.mjs` — `check:deps` fails the build otherwise. Adding one is a deliberate change to that list.
- A function body has at most **15 code lines**, React components included; a file at most **300 code lines** (blank and comment lines not counted). ESLint enforces it. Tests: the file limit only.

## 4. Error handling
- Business errors are codes (`FULL`, `REST`, …), reaching the UI as code + params, which the UI translates. No user-facing text on the server.
- No empty `catch` and no silent swallowing. Every failure the user needs to know about is shown.
- Server actions are idempotent (a request id from the client, recorded in `orgs/{orgId}/requests`). Short transactions; no network calls inside a transaction.
- Pick, cancel and swap transactions never write the period document — no hot documents.

## 5. Tests
- All logic in `packages/rules` — unit tests (≥ 95% coverage). Every callable — a test against the emulator, including **"a user from another org is denied"**.
- Every Security Rule — a test per role. A fixed bug → a test that would have failed before the fix.
- Test names describe behaviour ("blocks a second day shift when max is 1"). No `test.only`/`skip` committed.

## 6. UI
- Small function components; hooks by the rules; no `useEffect` to derive state.
- Accessibility is part of "done": real buttons, a label on every icon button, touch targets ≥ 44px, visible focus, never colour alone.
- RTL: logical CSS properties only (`margin-inline-start`, not `margin-left`).
- The design lives in the theme tokens (`web/src/theme/tokens.ts`) and the base components. Screens are checked at 390×844 and 1440×1000, light and dark.

## 7. Firestore
- Organizations are isolated: every document lives under `orgs/{orgId}`, and Security Rules deny every client write (`allow write: if false`).
- No query without an index in `firestore.indexes.json`.
- Every stored document has `v` and is read through its zod `parseX()`; a field with a narrower audience than its document lives in its own document.
- Listeners are closed in cleanup. Reads are bounded (`limit`, date range).

## 8. Clean code
- No dead code, no commented-out code, no `TODO` without an explanation.
- Descriptive names, no private abbreviations. Booleans `is/has/can`. Constants instead of magic numbers, named for what they mean.
- Comments explain **why**, not what, and describe the code as it is — no history, no references to tickets or past decisions.
- Hebrew copy is gender-neutral (plural imperative or verbal noun) — `check:copy` enforces it.

## 9. Commits
Small commits, imperative English subject ("Add REST check to checkAssignment"). No secrets and no personal data — test data is invented.
