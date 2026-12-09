// On the emulators: an admin connects the org's own Gmail account from settings. A wrong App
// Password is refused with the reason and nothing is stored; the right one shows the account as connected;
// disconnecting goes back to the system address. The emulator's stand-in Gmail accepts one password only
// (functions/src/email/mail-deps.ts). Screens are saved under e2e/screenshots.
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, shot } from './flow-helpers.ts';

const SCREEN = 'A05-Settings-Mail';
const ADDRESS = 'org-mail@example.test';
const WRONG_PASSWORD = 'wrongwrongwrongw';
const EMULATOR_APP_PASSWORD = 'test test test test';
// t() wraps parameters in Unicode isolates (U+2068 … U+2069).
const fill = (message: string): string => message.replace('{address}', `\u2068${ADDRESS}\u2069`);

test('an admin connects the org Gmail account and disconnects it', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  await adminPage.goto(`${orgUrl}/admin/settings?section=mail`);
  await expect(adminPage.getByRole('heading', { name: he.settings.mail.title })).toBeVisible();
  await expect(adminPage.getByText(he.settings.mail.none)).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '01-none');

  // A refused login keeps the sheet open with the reason; nothing is stored.
  await adminPage.getByRole('button', { name: he.settings.mail.connect }).click();
  const sheet = adminPage.getByRole('dialog', { name: he.settings.mail.sheetTitle });
  await sheet.getByLabel(he.settings.mail.address).fill(ADDRESS);
  await sheet.getByLabel(he.settings.mail.password).fill(WRONG_PASSWORD);
  await sheet.getByRole('button', { name: he.settings.mail.save }).click();
  await expect(sheet.getByText(he.settings.mail.error.login)).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '02-refused');

  // The right App Password, typed with its spaces as Google shows it, connects the account.
  await sheet.getByLabel(he.settings.mail.password).fill(EMULATOR_APP_PASSWORD);
  await sheet.getByRole('button', { name: he.settings.mail.save }).click();
  await expect(sheet).toBeHidden();
  await expect(adminPage.getByText(fill(he.settings.mail.connected))).toBeVisible();
  await expect(adminPage.getByText(he.state.saved)).toBeVisible();
  await shot(adminPage, testInfo, SCREEN, '03-connected');

  // Disconnecting asks first, then the org's emails go from the system address again.
  await adminPage.getByRole('button', { name: he.settings.mail.disconnect }).click();
  const confirm = adminPage.getByRole('dialog', { name: he.settings.mail.disconnectTitle });
  await expect(confirm.getByText(fill(he.settings.mail.disconnectText))).toBeVisible();
  await confirm.getByRole('button', { name: he.settings.mail.disconnect }).click();
  await expect(confirm).toBeHidden();
  await expect(adminPage.getByText(he.settings.mail.none)).toBeVisible();
});
