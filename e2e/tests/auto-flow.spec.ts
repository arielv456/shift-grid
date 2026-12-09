// Auto-assign, on the emulators: during a preferences stage the member marks a shift
// "cannot" from home (the admin is a member too); in the auto stage the admin opens auto-fill from the
// overview, runs a draft through the real solver in the functions emulator, takes one place out and
// publishes. Screens are saved under e2e/screenshots, named like the design references.
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, shot } from './flow-helpers.ts';
import { seedOpenPeriod, setStage } from './seed-period.ts';

/** The text of an ICU message before its first value, for matching text built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';
/** A solve in the functions emulator, cold, can take a while. */
const SOLVE_MS = 120_000;

test('a member marks preferences, and an admin runs, edits and publishes a draft', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.setTimeout(300_000);
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';
  const { periodId } = await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');

  // Preferences: home leads to the marks; a "cannot" is saved on the tap.
  await setStage(page.request, orgId, periodId, {
    method: 'preferences',
    fromHours: -1,
    toHours: 24,
  });
  await adminPage.goto(orgUrl);
  await expect(adminPage.getByText(lead(he.home.preferences.headline)).first()).toBeVisible({
    timeout: 30_000,
  });
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M02-Home', '07-preferences');
  await adminPage.getByRole('link', { name: he.preferences.title }).first().click();
  await expect(
    adminPage.getByRole('heading', { level: 1, name: he.preferences.title }),
  ).toBeVisible();
  // Each roster cell cycles can → prefer → cannot; its name carries the mark.
  const cell = adminPage.getByRole('table').first().getByRole('button').first();
  await cell.click();
  await expect(cell).toHaveAccessibleName(new RegExp(he.preferences.mark.prefer));
  await cell.click();
  await expect(cell).toHaveAccessibleName(new RegExp(he.preferences.mark.cannot));
  await expect(adminPage.getByText(he.preferences.saved).first()).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M04-Preferences', '01-default', { isFullPage: true });

  // Auto stage: the overview's auto-fill opens the draft screen; a run fills what it can.
  await setStage(page.request, orgId, periodId, { method: 'auto', fromHours: -1, toHours: 24 });
  await adminPage.goto(`${orgUrl}/admin/overview`);
  await adminPage.getByRole('link', { name: he.autoDraft.autoFill }).first().click();
  await expect(adminPage).toHaveURL(new RegExp(`/admin/periods/${periodId}/auto`));
  await expect(adminPage.getByText(he.autoDraft.empty.title)).toBeVisible();
  await adminPage.getByRole('button', { name: he.autoDraft.run }).click();
  // The summary opens with a plural block, so match its words: "שובצו {n} מתוך".
  const summary = adminPage.getByText(/שובצו \d+ מתוך/);
  await expect(summary.first()).toBeVisible({ timeout: SOLVE_MS });
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'A02-AutoDraft', '01-default', { isFullPage: true });

  // One place out of the draft, then publish.
  const remove = adminPage.getByRole('button', { name: new RegExp(lead(he.autoDraft.remove)) });
  const before = await remove.count();
  expect(before).toBeGreaterThan(0);
  await remove.first().click();
  await expect(remove).toHaveCount(before - 1);
  await adminPage.getByRole('button', { name: he.autoDraft.publish }).click();
  const confirm = adminPage.getByRole('dialog', { name: he.autoDraft.confirmPublish.title });
  await expect(confirm).toHaveCSS('opacity', '1');
  await expectNoViolations(adminPage);
  await confirm.getByRole('button', { name: he.autoDraft.confirmPublish.go }).click();
  await expect(adminPage.getByRole('heading', { name: he.autoDraft.published.title })).toBeVisible({
    timeout: SOLVE_MS,
  });
  await expectNoViolations(adminPage);
  await adminPage.context().close();
});
