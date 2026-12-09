// Member stages (M02-Home): the status card on home follows the stage the period is in — open with a
// cap, before opening, admins assigning, and closed. The admin is a member too, so their home is used.
// Screens are saved under e2e/screenshots, named like the design references.
import { expect, test, type Locator, type Page } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, shot } from './flow-helpers.ts';
import { seedOpenPeriod, setStage, type StageVariant } from './seed-period.ts';

/** The text of an ICU message before its first value, for matching text built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';

type Variant = {
  name: string;
  stage: StageVariant;
  shows: (page: Page) => Locator;
  /** A further check on this state. */
  then?: (page: Page) => Promise<void>;
};

/** "before": the opening can be added to a calendar, as a Google link or a file. */
async function addsOpeningToCalendar(page: Page): Promise<void> {
  await page.getByRole('button', { name: he.calendar.opening }).click();
  const sheet = page.getByRole('dialog', { name: he.calendar.opening });
  await expect(sheet).toHaveCSS('opacity', '1');
  await expect(sheet.getByRole('link', { name: new RegExp(he.calendar.google) })).toHaveAttribute(
    'href',
    /calendar\.google\.com/,
  );
  await expect(sheet.getByRole('button', { name: he.calendar.file })).toBeEnabled();
  await expectNoViolations(page);
  await sheet.getByRole('button', { name: he.action.back }).click();
  await expect(sheet).toBeHidden();
}

const VARIANTS: Variant[] = [
  {
    name: '02-open-with-a-cap',
    stage: { method: 'open', fromHours: -1, toHours: 24, perMemberCap: 2 },
    shows: (page) => page.getByText(new RegExp(lead(he.home.headline.cap))),
  },
  {
    name: '04-before-opening',
    stage: { method: 'open', fromHours: 24, toHours: 30 },
    shows: (page) => page.getByText(new RegExp(lead(he.home.before))),
    then: addsOpeningToCalendar,
  },
  {
    name: '08-admin-assigning',
    stage: { method: 'manual', fromHours: -1, toHours: 24 },
    shows: (page) => page.getByRole('heading', { name: he.home.assigning.title }),
  },
  {
    name: '09-closed',
    stage: { method: 'open', fromHours: -30, toHours: -1 },
    shows: (page) => page.getByRole('heading', { name: he.home.closed.title }),
  },
];

test('home shows the card of the stage the period is in', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';
  const { periodId } = await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');
  for (const { name, stage, shows, then } of VARIANTS) {
    await setStage(page.request, orgId, periodId, stage);
    await expect(shows(adminPage).first()).toBeVisible();
    await expectNoViolations(adminPage);
    await shot(adminPage, testInfo, 'M02-Home', name);
    await then?.(adminPage);
  }
  await adminPage.context().close();
});

test('home asks for nothing once every place is taken', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';
  await seedOpenPeriod(page.request, orgId, 'שבוע מלא', 'e2e-someone-else');
  await expect(adminPage.getByRole('heading', { name: he.home.headline.full })).toBeVisible();
  await expect(adminPage.getByText(he.home.fullText)).toBeVisible();
  await expect(adminPage.getByRole('link', { name: he.home.cta, exact: true })).toHaveCount(0);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M02-Home', '10-nothing-left');
  await adminPage.context().close();
});
