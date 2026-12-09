import { expect, type APIRequestContext, type Page } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };

const PROJECT = 'demo-shift-grid';
const AUTH = `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT}`;
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
/** The emulators accept this token as the project owner; it exists nowhere else. */
const OWNER = { Authorization: 'Bearer owner' };

export type TestUser = { email: string; name: string };

/** An invented person, unique per test and per run, so parallel tests never share an account. */
export function testUser(label: string): TestUser {
  const unique = `${label}-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}`;
  return { email: `${unique}@example.test`, name: `Test ${label}` };
}

/**
 * Finishes a Google sign-in on the Auth emulator's fake account page, which the app has just redirected
 * to. With a `user` the account gets that email; without, the emulator invents one.
 * The emulator re-renders its account list whenever another test adds an account, which can swallow a
 * click on "add new account"; the step is repeated until the form it opens is there.
 */
export async function completeEmulatorSignIn(page: Page, user?: TestUser): Promise<void> {
  const generate = page.getByRole('button', { name: /auto-generate user information/i });
  await expect(async () => {
    if (!(await generate.isVisible())) {
      await page.getByRole('button', { name: /add new account/i }).click({ timeout: 2_000 });
    }
    await expect(generate).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await generate.click();
  if (user) {
    await page.locator('#email-input').fill(user.email);
    await page.locator('#display-name-input').fill(user.name);
  }
  await page.getByRole('button', { name: /sign in with google/i }).click();
}

/** Signs in from the sign-in page and waits for the page a user with no org lands on. */
export async function signInWithEmulator(page: Page, user?: TestUser): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: he.auth.signInWithGoogle }).click();
  await completeEmulatorSignIn(page, user);
  await expect(page.getByRole('heading', { name: he.join.noOrgTitle })).toBeVisible();
}

/** Makes a signed-up user the super-admin, the way it is done by hand in the console. */
export async function makePlatformAdmin(request: APIRequestContext, user: TestUser): Promise<void> {
  const lookup = await request.post(`${AUTH}/accounts:lookup`, {
    headers: OWNER,
    data: { email: [user.email] },
  });
  const found = (await lookup.json()) as { users?: { localId: string }[] };
  const uid = found.users?.[0]?.localId;
  if (!uid) throw new Error('The test user is not in the Auth emulator');
  const written = await request.patch(`${FIRESTORE}/platformAdmins/${uid}`, {
    headers: OWNER,
    data: { fields: { v: { integerValue: '1' } } },
  });
  expect(written.ok()).toBe(true);
}
