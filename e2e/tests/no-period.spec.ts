// The member screens before any period, on the emulators: each says what it will hold, and an admin
// is offered the next step — the first-period guide — on my shifts, the board and swaps, with no settings
// banner on the home. The personal-settings tab is named as such. Screens are saved under
// e2e/screenshots/M02-Home (the design's "no period" state, with the admin's buttons added).
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, navName, shot } from './flow-helpers.ts';

test('an admin with no period is offered the first-period guide on every member screen @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const start = adminPage.getByRole('link', { name: he.home.none.admin.start });

  await expect(adminPage.getByText(he.home.none.admin.first)).toBeVisible();
  await expect(start).toBeVisible();
  await expect(adminPage.getByRole('link', { name: he.home.none.admin.invite })).toBeVisible();
  await expect(adminPage.getByText(he.settings.incomplete.title)).toHaveCount(0);
  await expect(adminPage.getByRole('link', { name: navName('more') }).first()).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M02-Home', '11-no-period-admin');

  for (const [path, purpose] of [
    ['board', he.home.none.purpose.board],
    ['swaps', he.home.none.purpose.swaps],
  ] as const) {
    await adminPage.goto(`${orgUrl}/${path}`);
    await expect(adminPage.getByText(purpose)).toBeVisible();
    await expect(start).toBeVisible();
  }
  await expectNoViolations(adminPage);

  await start.click();
  await expect(adminPage.getByRole('heading', { level: 1, name: he.guide.title })).toBeVisible();

  await adminPage.context().close();
});
