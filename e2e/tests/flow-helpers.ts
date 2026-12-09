// Shared steps of the end-to-end flows: an axe check, screenshots per screen and state, and an org with
// its first admin signed in.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Browser, type Locator, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import {
  completeEmulatorSignIn,
  makePlatformAdmin,
  signInWithEmulator,
  testUser,
  type TestUser,
} from './sign-in-helper.ts';

const SHOTS = join(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');

/** A member tab's link name: the full label in the side menu, one word on the phone's bottom bar. */
export const navName = (key: keyof typeof he.nav.short): RegExp =>
  new RegExp(`^(${he.nav[key]}|${he.nav.short[key]})$`);

/**
 * The shifts of one day on the board, in time order (day, evening, night). Found by the name every shift
 * button starts with — "{day name} {D.M}, …" — so it works on the roster sheet in either orientation
 * And on the card list alike.
 */
export function dayShifts(page: Page, date: string): Locator {
  const [, month, day] = date.split('-').map(Number);
  // The date may sit inside Unicode isolates, so only digits and dots around it are ruled out.
  const name = new RegExp(`(^|[^\\d.])${String(day)}\\.${String(month)}(?![\\d.])`);
  return page.getByRole('tabpanel').getByRole('button', { name });
}

/**
 * Waits until a closed sheet's own history entry is popped: `history.back` is asynchronous, so a
 * `page.goto` right after closing a sheet can be aborted by that pop.
 */
export async function sheetHistorySettled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const state: unknown = window.history.state;
    return !(typeof state === 'object' && state !== null && 'shiftGridSheet' in state);
  });
}

/**
 * One of a published period's actions (share, print, auto-fill): in the row of buttons on a desktop, in
 * the "⋯" sheet on a phone.
 */
export async function periodAction(page: Page, name: string): Promise<Locator> {
  await sheetHistorySettled(page);
  const more = page.getByRole('button', { name: he.overview.actions });
  const direct = page.getByRole('button', { name }).or(page.getByRole('link', { name }));
  await expect(more.or(direct).first()).toBeVisible();
  if (await more.isVisible()) await more.click();
  return direct.first();
}

export async function expectNoViolations(page: Page): Promise<void> {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/**
 * Opens an admin screen as a person would: from the side menu on a desktop; on a phone, the admin
 * tab and then that screen's row on the admin home. In-app, so stand-ins set on the page survive.
 */
export async function openAdmin(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  // A menu item may carry the waiting count after a comma.
  const item = new RegExp(`^${name}(\\s*,|$)`);
  if (testInfo.project.name.startsWith('desktop')) {
    await page.getByRole('link', { name: item }).first().click();
    return;
  }
  await page.getByRole('link', { name: new RegExp(`^${he.nav.admin}(\\s*,|$)`) }).click();
  await expect(page.getByRole('heading', { level: 1, name: he.dashboard.title })).toBeVisible();
  if (name === he.nav.dashboard) return;
  // On the dashboard a section's row reads as its name and then what it holds.
  await page.getByRole('link', { name: new RegExp(`^${name} `) }).click();
}

/** Saves `<screen>/<device>-<state>-<theme>.png` for the four design viewports; the smoke run saves nothing. */
export async function shot(
  page: Page,
  testInfo: TestInfo,
  screen: string,
  state: string,
  options: { isFullPage?: boolean } = {},
): Promise<void> {
  const [device, theme] = testInfo.project.name.split('-');
  if (device !== 'mobile' && device !== 'desktop') return;
  const file = join(SHOTS, screen, `${device}-${state}-${theme ?? ''}.png`);
  mkdirSync(dirname(file), { recursive: true });
  // Rubik loads after first paint; a shot taken before shows the fallback font.
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // A phone screenshot is one screen, like most references; a desktop one is the whole page. A screen whose
  // phone reference is a full page (A01-Overview) asks for one.
  await page.screenshot({
    path: file,
    fullPage: device === 'desktop' || options.isFullPage === true,
  });
}

/** Opens a join link in a browser of its own, signs in from it, and returns the page. */
export async function joinAs(
  browser: Browser,
  link: string,
  user: TestUser,
  testInfo: TestInfo,
): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByRole('heading', { name: he.join.invitedTitle })).toBeVisible();
  await shot(page, testInfo, 'M01-Auth', '02-invite');
  await page.getByRole('button', { name: he.join.signInAndJoin }).click();
  await completeEmulatorSignIn(page, user);
  return page;
}

export type Setup = {
  adminPage: Page;
  orgUrl: string;
  orgName: string;
  local: (link: string) => string;
};

/** The super-admin creates an org; its first admin joins by the personal link and lands inside. */
export async function createOrg(
  page: Page,
  browser: Browser,
  baseURL: string | undefined,
  testInfo: TestInfo,
): Promise<Setup> {
  const label = testInfo.project.name;
  const owner = testUser(`owner-${label}`);
  const admin = testUser(`admin-${label}`);
  // Two tests of one project can start in the same millisecond; the random part keeps the names apart.
  const orgName = `Org ${label} ${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}`;
  const local = (link: string): string => new URL(new URL(link).pathname, baseURL).toString();

  await signInWithEmulator(page, owner);
  await shot(page, testInfo, 'M01-Auth', '06-no-org');
  await makePlatformAdmin(page.request, owner);
  await page.goto('/platform/orgs');
  await expect(page.getByRole('heading', { level: 1, name: he.platform.title })).toBeVisible();
  await page.getByRole('button', { name: he.platform.new.title }).click();
  const newOrg = page.getByRole('dialog', { name: he.platform.new.title });
  await newOrg.getByLabel(he.platform.new.name).fill(orgName);
  await newOrg.getByLabel(he.platform.new.email).fill(admin.email);
  await expect(newOrg).toHaveCSS('opacity', '1');
  await expectNoViolations(page);
  await shot(page, testInfo, 'P01-Orgs', '02-new-org');
  await newOrg.getByRole('button', { name: he.platform.new.create }).click();
  const created = page.getByRole('dialog', { name: he.platform.created.title });
  const adminLink = local(await created.getByTestId('join-link').innerText());
  await created.getByRole('button', { name: he.action.done }).click();
  await expect(page.getByText(orgName)).toBeVisible();
  await expect(created).toBeHidden();
  await expectNoViolations(page);
  await shot(page, testInfo, 'P01-Orgs', '01-list');

  // The first admin signs in from the link with the invited address and is inside at once.
  const adminPage = await joinAs(browser, adminLink, admin, testInfo);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
  await expect(adminPage.getByRole('link', { name: he.home.none.admin.start })).toBeVisible();
  await expectNoViolations(adminPage);
  return { adminPage, orgUrl: adminPage.url().replace(/\/$/, ''), orgName, local };
}
