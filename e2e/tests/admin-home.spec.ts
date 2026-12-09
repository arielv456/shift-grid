// The admin dashboard as the way into the admin screens, on the emulators: on a phone the
// admin tab opens the dashboard, which lists the admin sections, each with what it holds; a screen opened
// from it leads back up, to the dashboard or to the section above it. On a desktop the side menu holds the
// sections. Screens are saved under e2e/screenshots/A00-Dashboard.
import { expect, test, type Locator, type Page } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, openAdmin, shot } from './flow-helpers.ts';

const SCREEN = 'A00-Dashboard';
const SECTIONS = ['periods', 'members', 'settings', 'log'] as const;
// t() wraps parameters in Unicode isolates (U+2068 … U+2069).
const backTo = (name: string): string => he.nav.backTo.replace('{name}', `⁨${name}⁩`);

test('the dashboard leads to the admin sections and each leads back up @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const isDesktop = testInfo.project.name.startsWith('desktop');
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);

  await openAdmin(adminPage, testInfo, he.nav.dashboard);
  await expect(
    adminPage.getByRole('heading', { level: 1, name: he.dashboard.title }),
  ).toBeVisible();
  // No period yet: the dashboard offers the first-period guide.
  await expect(adminPage.getByRole('link', { name: he.periods.empty.guide })).toBeVisible();
  for (const key of SECTIONS) {
    if (isDesktop) {
      await expect(
        adminPage.getByRole('link', { name: he.nav[key], exact: true }).first(),
      ).toBeVisible();
    } else {
      const row = adminPage.getByRole('link', { name: new RegExp(`^${he.nav[key]} `) });
      await expect(row).toContainText(he.adminHome[key]);
    }
  }
  // The dashboard is the top: nothing to go back to.
  await expect(adminPage.getByRole('link', { name: backTo(he.nav.admin) })).toHaveCount(0);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '02-empty', { isFullPage: true });

  await openAdmin(adminPage, testInfo, he.nav.periods);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.periods })).toBeVisible();
  const toHome = adminPage.getByRole('link', { name: backTo(he.nav.admin) });
  if (isDesktop) {
    await expect(toHome).toBeHidden();
  } else {
    await expect(toHome).toBeVisible();
    await expectNoViolations(adminPage);
    await toHome.click();
    await expect(
      adminPage.getByRole('heading', { level: 1, name: he.dashboard.title }),
    ).toBeVisible();
  }

  // Below a section, the way back leads to that section.
  await adminPage.goto(`${orgUrl}/admin/periods/start`);
  const toPeriods = adminPage.getByRole('link', { name: backTo(he.nav.periods) });
  if (isDesktop) await expect(toPeriods).toBeHidden();
  else {
    await toPeriods.click();
    await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.periods })).toBeVisible();
  }

  // Reports are the log section's own second screen: back from them leads to the dashboard.
  await adminPage.goto(`${orgUrl}/admin/reports`);
  await expect(adminPage).toHaveURL(/\/admin\/log\/reports$/);
  await expect(
    adminPage.getByRole('link', { name: he.log.tabs.reports, exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  if (!isDesktop) await expect(toHome).toBeVisible();

  await adminPage.context().close();
});

test('a page opened from the menu starts at its top, not where the last page was scrolled', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const { adminPage } = await createOrg(page, browser, baseURL, testInfo);
  await openAdmin(adminPage, testInfo, he.nav.dashboard);
  // Scrolled before its content replaced the placeholder, the page would drop back to the top.
  await expect(adminPage.getByRole('link', { name: he.periods.empty.guide })).toBeVisible();
  // A short window, so both pages are taller than it and scroll.
  const viewport = adminPage.viewportSize();
  await adminPage.setViewportSize({ width: viewport?.width ?? 390, height: 200 });
  await adminPage.evaluate(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight });
  });
  await expect.poll(() => adminPage.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await openAdmin(adminPage, testInfo, he.nav.members);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.members })).toBeVisible();
  // Read once the page is in and taller than the window: a short loading state would bring any
  // scroll back to 0 by itself and hide the bug.
  const scrollRoom = (): Promise<number> =>
    adminPage.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  await expect.poll(scrollRoom).toBeGreaterThan(100);
  expect(await adminPage.evaluate(() => window.scrollY)).toBe(0);

  await adminPage.context().close();
});

/** Clicks without Playwright's scrolling the element into view first, so the page stays where it was put. */
async function tap(locator: Locator): Promise<void> {
  await locator.evaluate((element: HTMLElement) => {
    element.click();
  });
}

/** Scrolls the loaded dashboard to `top` and opens the members page from it. */
async function leaveDashboardAt(adminPage: Page, top: number, isDesktop: boolean): Promise<void> {
  // Scrolled before its content replaced the placeholder, the page would drop back to the top.
  await expect(adminPage.getByRole('link', { name: he.periods.empty.guide })).toBeVisible();
  // Scrolled by the wheel as a person would: a page just returned to holds its position until the
  // person's own scrolling ends the hold, and a scroll from script does not end it.
  const scrollY = (): Promise<number> => adminPage.evaluate(() => window.scrollY);
  await adminPage.mouse.move(100, 100);
  await adminPage.mouse.wheel(0, top - (await scrollY()));
  await expect.poll(scrollY).toBe(top);
  const members = isDesktop
    ? adminPage.getByRole('link', { name: new RegExp(`^${he.nav.members}(\\s*,|$)`) }).first()
    : adminPage.getByRole('link', { name: new RegExp(`^${he.nav.members} `) });
  await tap(members);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.members })).toBeVisible();
}

/** The dashboard is back, its content in, at `top`. */
async function expectDashboardAt(adminPage: Page, top: number): Promise<void> {
  await expect(adminPage.getByRole('link', { name: he.periods.empty.guide })).toBeVisible();
  await expect.poll(() => adminPage.evaluate(() => window.scrollY)).toBe(top);
}

test('a page returned to opens where it was left, by back or by the way back up', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const isDesktop = testInfo.project.name.startsWith('desktop');
  const { adminPage } = await createOrg(page, browser, baseURL, testInfo);
  await openAdmin(adminPage, testInfo, he.nav.dashboard);
  const viewport = adminPage.viewportSize();
  await adminPage.setViewportSize({ width: viewport?.width ?? 390, height: 200 });

  // The browser's or the phone's back.
  await leaveDashboardAt(adminPage, 100, isDesktop);
  await adminPage.goBack();
  await expectDashboardAt(adminPage, 100);

  // The way back up at the top of an admin screen, a phone control (the desktop has the side menu).
  if (!isDesktop) {
    await leaveDashboardAt(adminPage, 150, isDesktop);
    await tap(adminPage.getByRole('link', { name: backTo(he.nav.admin) }));
    await expectDashboardAt(adminPage, 150);
  }

  await adminPage.context().close();
});
