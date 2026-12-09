// The super-admin's usage screen, on the emulators: numbers from the nightly snapshots and
// the live org list, the way to the organizations screen, and the refusal for anyone else. The snapshots
// are written straight to the emulator, as the dispatcher's nightly run would. Screens are saved under
// e2e/screenshots/P02-Usage.
import { expect, test, type APIRequestContext } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { expectNoViolations, shot } from './flow-helpers.ts';
import { makePlatformAdmin, signInWithEmulator, testUser } from './sign-in-helper.ts';

const SCREEN = 'P02-Usage';
const PROJECT = 'demo-shift-grid';
const FIRESTORE = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: 'Bearer owner' };

type Value =
  | { integerValue: string }
  | { stringValue: string }
  | { nullValue: null }
  | { timestampValue: string }
  | { mapValue: { fields: Record<string, Value> } };

/** A plain object as Firestore REST fields: numbers are integers, `at` keys are timestamps. */
function toValue(value: unknown, key = ''): Value {
  if (value === null) return { nullValue: null };
  if (typeof value === 'number') {
    return key === 'computedAt'
      ? { timestampValue: new Date(value).toISOString() }
      : { integerValue: String(value) };
  }
  if (typeof value === 'string') return { stringValue: value };
  const fields = Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([name, item]) => [
      name,
      toValue(item, name),
    ]),
  );
  return { mapValue: { fields } };
}

function utcDate(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

async function seedSnapshot(request: APIRequestContext, daysAgo: number, active: number) {
  const date = utcDate(daysAgo);
  const snapshot = {
    v: 1,
    date,
    computedAt: Date.now() - (daysAgo - 1) * 86_400_000,
    totals: {
      orgsActive: 2,
      orgsDisabled: 0,
      orgsWaitingForAdmin: 1,
      membersWithAccount: 19,
      membersNoLogin: 5,
      activeDay: active,
      active7: 17,
      active30: 19,
    },
    orgs: {},
    engagement: {
      invitesSent: 23,
      invitesUsed: 19,
      firstPickMedianMinutes: 185,
      quotaMet: 15,
      quotaMembers: 17,
      swapsRequested: 15,
      swapsDone: 12,
      selfCancels: 4,
      periodsPublished: 9,
      periodsWithAuto: 2,
    },
    operations: { failedNotifications7: 2, integrityMismatches: 0 },
  };
  const { mapValue } = toValue(snapshot) as { mapValue: { fields: Record<string, Value> } };
  const written = await request.patch(`${FIRESTORE}/platform/stats/daily/${date}`, {
    headers: OWNER,
    data: { fields: mapValue.fields },
  });
  expect(written.ok()).toBe(true);
}

test('the super-admin sees usage numbers and reaches the organizations @smoke', async ({
  page,
}, testInfo) => {
  const owner = testUser(`usage-${testInfo.project.name}`);
  await signInWithEmulator(page, owner);
  await makePlatformAdmin(page.request, owner);
  for (const [daysAgo, active] of [
    [3, 9],
    [2, 12],
    [1, 14],
  ] as const) {
    await seedSnapshot(page.request, daysAgo, active);
  }

  await page.goto('/platform');
  await expect(page.getByRole('heading', { level: 1, name: he.usage.title })).toBeVisible();
  await expect(page.getByText(he.usage.active7, { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /14/ })).toBeVisible();
  await expect(page.getByText(he.usage.figure.firstPick)).toBeVisible();
  await expect(page.getByRole('heading', { name: he.usage.byOrg })).toBeVisible();
  await expectNoViolations(page);
  await shot(page, testInfo, SCREEN, '01-usage', { isFullPage: true });

  await page.getByRole('link', { name: he.platform.title, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: he.platform.title })).toBeVisible();
});

test('anyone else who opens the usage screen is refused', async ({ page }, testInfo) => {
  await signInWithEmulator(page, testUser(`not-super-${testInfo.project.name}`));
  await page.goto('/platform');
  await expect(page.getByText(he.state.errorTitle)).toBeVisible();
  await expect(page.getByText(he.usage.figure.firstPick)).toHaveCount(0);
});
