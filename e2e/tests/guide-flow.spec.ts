// The first-period guide, on the emulators: a new org's admin starts from the empty periods
// screen, keeps the suggested night shift and adds a day shift, picks the dates, "members choose" and the
// self-cancel rule, and creates and publishes it at the end. Nothing is saved before that last button
// the steps keep a draft in the tab, which a reload keeps. Screens are saved under
// e2e/screenshots/G01-Guide; the guide has no design file of its own and is built from the approved
// components.
import { expect, test } from '@playwright/test';
import server from '../../functions/src/i18n/he.json' with { type: 'json' };
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, shot } from './flow-helpers.ts';

const SCREEN = 'G01-Guide';
/** The one save at the end is several calls in a row (shifts, rule, period, stage, publish). */
const SAVE_ALL_MS = 30_000;
const progress = (step: number): string =>
  he.guide.progress.replace('{step}', String(step)).replace('{total}', '5');

test('a new admin publishes a first period with the guide @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);

  // No periods yet: the guide is the main way in.
  await adminPage.goto(`${orgUrl}/admin/periods`);
  await expect(adminPage.getByText(he.periods.empty.title)).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '00-empty');
  await adminPage.getByRole('link', { name: he.periods.empty.guide }).click();

  // Step 1: a suggested night shift is already there; a second one is added and becomes a day shift.
  await expect(adminPage.getByText(progress(1))).toBeVisible();
  await expect(adminPage.getByRole('heading', { name: he.guide.shifts.title })).toBeVisible();
  await expect(adminPage.getByLabel(he.settings.catalogue.name)).toHaveValue(
    server.template.category.night,
  );
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '01-shifts');
  await adminPage.getByRole('button', { name: he.guide.shifts.addAnother }).click();
  // One card is open at a time: the night folds into a line with an edit button, the new day is open.
  await expect(adminPage.getByLabel(he.settings.catalogue.name)).toHaveCount(1);
  await expect(adminPage.getByLabel(he.settings.catalogue.name)).toHaveValue(
    server.template.category.day,
  );
  // t() wraps parameters in Unicode isolates (U+2068 … U+2069).
  const editNight = he.guide.shifts.editNamed.replace(
    '{name}',
    `⁨${server.template.category.night}⁩`,
  );
  await expect(adminPage.getByRole('button', { name: editNight })).toBeVisible();
  await adminPage.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await shot(adminPage, testInfo, SCREEN, '01-shifts-folded');
  await adminPage.getByRole('button', { name: he.recurring.more }).click();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '01-shifts-two', { isFullPage: true });
  await adminPage.getByRole('button', { name: he.guide.next }).click();

  // Step 2: the suggested week; the count includes the two recurring shifts not saved yet.
  await expect(adminPage.getByText(progress(2))).toBeVisible();
  await expect(adminPage.getByText(/14 משמרות/)).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '02-dates');
  await adminPage.getByRole('button', { name: he.guide.next }).click();

  // Step 3: "members choose" is chosen by default; a reload keeps the step and the answers so far.
  await expect(adminPage.getByText(progress(3))).toBeVisible();
  await adminPage.reload();
  await expect(adminPage.getByText(progress(3))).toBeVisible();
  await expect(
    adminPage.getByRole('radio', { name: new RegExp(he.periods.method.open) }),
  ).toBeChecked();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '03-stage');
  await adminPage.getByRole('button', { name: he.guide.next }).click();

  // Step 4: the self-cancel rule has no suggested value; "continue" waits for one.
  await expect(adminPage.getByText(progress(4))).toBeVisible();
  const next = adminPage.getByRole('button', { name: he.guide.next });
  await expect(next).toBeDisabled();
  await adminPage.getByLabel(he.settings.swaps.selfCancel).fill('12');
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '04-cancel');
  await next.click();

  // Step 5: the summary, worked out from the draft, and the two ways to finish.
  await expect(adminPage.getByText(progress(5))).toBeVisible();
  await expect(adminPage.getByText(/14 משמרות/)).toBeVisible();
  await expect(adminPage.getByRole('button', { name: he.guide.review.saveDraft })).toBeEnabled();
  const publish = adminPage.getByRole('button', { name: he.guide.review.publish });
  await expect(publish).toBeEnabled();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '05-review', { isFullPage: true });
  await publish.click();

  await expect(adminPage.getByRole('heading', { name: he.guide.done.title })).toBeVisible({
    timeout: SAVE_ALL_MS,
  });
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '06-done');

  // The editor shows where the shifts came from: the recurring shifts, above the days.
  await adminPage.getByRole('link', { name: he.guide.toEditor }).click();
  // A published period's settings are folded under its live status.
  await adminPage.getByRole('button', { name: he.periods.settings.show }).click();
  await adminPage
    .getByRole('link', { name: new RegExp(`\\.\\s\\u2068?${he.periods.tab.shifts}\\u2069?\\s`) })
    .click();
  await expect(adminPage.getByRole('heading', { name: he.recurring.title })).toBeVisible();
  await expect(
    adminPage.getByRole('button', {
      name: new RegExp(he.periods.shifts.editNamed.split('{')[0] ?? ''),
    }),
  ).toHaveCount(14);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '07-editor-shifts');

  await adminPage.context().close();
});
