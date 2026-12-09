// Sharing, print and the reminders banner (designs A01-Overview, M02-Home): the admin
// shares the period as text by day (names and shifts only) and opens the printable board; on a phone,
// home offers the install steps and the banner stays closed after a reload; signing out forgets the device.
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import {
  createOrg,
  expectNoViolations,
  openAdmin,
  periodAction,
  shot,
  dayShifts,
} from './flow-helpers.ts';
import { seedOpenPeriod } from './seed-period.ts';

/** Unicode isolates around names, dropped before comparing text. */
const plain = (text: string): string => text.replace(/[⁦-⁩]/g, '');

test('the admin shares and prints the period; a phone shows the install steps', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const isPhone = testInfo.project.name.startsWith('mobile');
  const { adminPage, orgUrl, orgName } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';
  const { shifts } = await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');
  const first = shifts[0];
  if (first === undefined) throw new Error('The seeded period has no shifts');

  // Home on a phone: the banner offers the install steps; closed, it stays closed. A desktop shows none.
  const banner = adminPage.getByRole('complementary', { name: he.reminders.title });
  if (isPhone) {
    await expect(banner).toBeVisible();
    await shot(adminPage, testInfo, 'M02-Home', 'reminders-banner');
    await banner.getByRole('button', { name: he.reminders.howTo }).click();
    const steps = adminPage.getByRole('dialog', { name: he.reminders.installTitle });
    await expect(steps).toHaveCSS('opacity', '1');
    await expectNoViolations(adminPage);
    await shot(adminPage, testInfo, 'M02-Home', 'install-steps');
    await steps.getByRole('button', { name: he.reminders.gotIt }).click();
    await expect(steps).toBeHidden();
    await banner.getByRole('button', { name: he.reminders.hide }).click();
    await expect(banner).toHaveCount(0);
    await adminPage.reload();
    await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
    await expect(banner).toHaveCount(0);
  } else {
    await expect(banner).toBeHidden();
  }

  // The admin, a member too, takes the first shift so the board has a name on it.
  await adminPage.goto(`${orgUrl}/board`);
  await adminPage.getByRole('tab', { name: he.board.all }).click();
  await dayShifts(adminPage, first.date).first().click();
  await adminPage
    .getByRole('dialog', { name: he.board.pickTitle })
    .getByRole('button', { name: he.board.pick })
    .click();
  await expect(adminPage.getByText(he.board.saved)).toBeVisible();

  // "Share on WhatsApp" hands the text by day to the share sheet.
  await adminPage.evaluate(() => {
    const shared: string[] = [];
    Object.assign(window, { sharedTexts: shared });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (data: { text: string }) => {
        shared.push(data.text);
        return Promise.resolve();
      },
    });
  });
  // In-app navigation keeps the stand-in share sheet.
  await openAdmin(adminPage, testInfo, he.nav.dashboard);
  await adminPage
    .getByRole('link', { name: new RegExp(`^${he.dashboard.toPeriod} `) })
    .first()
    .click();
  const shareButton = await periodAction(adminPage, he.overview.share.button);
  await expect(shareButton).toBeVisible();
  await shot(adminPage, testInfo, 'A01-Overview', 'share', { isFullPage: true });
  await shareButton.click();
  const text = plain(
    await adminPage.evaluate(
      () => (window as unknown as { sharedTexts: string[] }).sharedTexts[0] ?? '',
    ),
  );
  const lines = text.split('\n');
  expect(lines[0]).toBe(`${orgName} · שבוע לדוגמה`);
  expect(
    lines.filter((line) => line.endsWith(`: Test admin-${testInfo.project.name}`)),
  ).toHaveLength(1);
  expect(text).not.toContain(he.overview.notCompleted.split(' (')[0] ?? '');
  // On a phone the "⋯" sheet fades out after the tap; axe would read its title half-faded.
  await expect(adminPage.getByRole('dialog', { name: he.overview.actions })).toHaveCount(0);
  await expectNoViolations(adminPage);

  // The printable board: its own page, a table by day, light whatever the theme.
  await (await periodAction(adminPage, he.overview.print.button)).click();
  // The print's own table, by its names column: the overview's roster tables are tables too.
  const names = adminPage.getByRole('columnheader', { name: he.overview.print.names });
  const table = adminPage.getByRole('table').filter({ has: names });
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader', { name: he.overview.print.names })).toBeVisible();
  await expect(table).toContainText(`Test admin-${testInfo.project.name}`);
  await expect(adminPage.getByRole('navigation')).toHaveCount(0);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'A01-Overview', 'print');

  // Signing out tells the server to forget this device first.
  const forgets: string[] = [];
  await adminPage.route('**/unregisterDevice', async (route) => {
    forgets.push(route.request().url());
    await route.continue();
  });
  await adminPage.evaluate(() => {
    localStorage.setItem('sg.deviceId', 'e2e-device-0001');
  });
  await adminPage.goto(`${orgUrl}/more`);
  await adminPage.getByRole('button', { name: he.auth.signOutOfAccount }).click();
  await expect(adminPage.getByRole('button', { name: he.auth.signInWithGoogle })).toBeVisible();
  expect(forgets).toHaveLength(1);
  await adminPage.context().close();
});
