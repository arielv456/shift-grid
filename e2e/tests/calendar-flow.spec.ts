// Calendar (designs M07-MyShift "add to calendar", M02-Home, M06-Profile): a member adds
// one of their shifts to Google Calendar or downloads it as an .ics file whose UID is the feed's, then makes
// the personal calendar link, sees it only once, and replaces it after a confirmation. The admin is a member
// too, so their own shift is used. Screens are saved under e2e/screenshots, named like the design references.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import {
  createOrg,
  expectNoViolations,
  navName,
  sheetHistorySettled,
  shot,
  dayShifts,
} from './flow-helpers.ts';
import { seedOpenPeriod } from './seed-period.ts';

/** The text of an ICU message before its first value, for matching a label built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';
/** RFC 5545 lines with their folds undone. */
const unfolded = (ics: string): string[] => ics.replace(/\r\n /g, '').split('\r\n');
const FEED_PATH = /\/cal\/v1_[A-Za-z0-9_-]{22}\.ics$/;

test('a member adds a shift to the calendar and makes, then replaces, the calendar link', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';
  const { shifts } = await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');
  const first = shifts[0];
  if (first === undefined) throw new Error('The seeded period has no shifts');

  // The member picks the first day's morning shift.
  await adminPage.goto(`${orgUrl}/board`);
  await adminPage.getByRole('tab', { name: he.board.all }).click();
  await dayShifts(adminPage, first.date).first().click();
  const confirm = adminPage.getByRole('dialog', { name: he.board.pickTitle });
  await confirm.getByRole('button', { name: he.board.pick }).click();
  await expect(adminPage.getByText(he.board.saved)).toBeVisible();
  await adminPage
    .getByRole('link', { name: navName('myShifts') })
    .first()
    .click();

  // "Add to calendar": a Google Calendar link in the org's zone, and a file with the feed's UID.
  await adminPage
    .getByRole('button', { name: new RegExp(lead(he.calendar.addNamed)) })
    .first()
    .click();
  const sheet = adminPage.getByRole('dialog', { name: he.calendar.add });
  await expect(sheet).toHaveCSS('opacity', '1');
  const google = sheet.getByRole('link', { name: he.calendar.google });
  await expect(google).toHaveAttribute(
    'href',
    /^https:\/\/calendar\.google\.com\/calendar\/render\?/,
  );
  await expect(google).toHaveAttribute('href', /ctz=Asia%2FJerusalem/);
  await expect(google).toHaveAttribute('rel', /noreferrer/);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M07-MyShift', '04-add-to-calendar');
  const [download] = await Promise.all([
    adminPage.waitForEvent('download'),
    sheet.getByRole('button', { name: he.calendar.file }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`shift-${first.date}.ics`);
  const lines = unfolded(readFileSync(await download.path(), 'utf8'));
  expect(lines).toContain('BEGIN:VCALENDAR');
  // The title is the feed's, character for character: no invisible direction marks.
  const summary = lines.find((line) => line.startsWith('SUMMARY:')) ?? '';
  expect(summary).toMatch(/^SUMMARY:Org .+: .+ · שער$/);
  expect(summary).not.toMatch(/[⁦-⁩]/);
  expect(lines.filter((line) => line.startsWith('UID:'))).toEqual([
    expect.stringMatching(
      new RegExp(`^UID:${orgId}\\.${first.id}\\.[^@]+@shift-grid\\.web\\.app$`),
    ),
  ]);
  expect(lines).toContain(`DTSTART;TZID=Asia/Jerusalem:${first.date.replaceAll('-', '')}T060000`);
  await sheet.getByRole('button', { name: he.action.back }).click();
  await expect(sheet).toBeHidden();
  await sheetHistorySettled(adminPage);

  // The personal link, from "more": shown once, right after it is made.
  await adminPage.goto(`${orgUrl}/more`);
  await adminPage.getByRole('button', { name: he.calendar.create }).click();
  const link = adminPage.getByTestId('calendar-link');
  await expect(link).toHaveText(FEED_PATH);
  const firstLink = await link.innerText();
  await expectNoViolations(adminPage);

  // Back later, the link is no longer shown; replacing it asks first and gives a new one. The screenshot is
  // of this state, as in the design, so no token is ever in a committed picture.
  await adminPage.reload();
  await expect(adminPage.getByText(new RegExp(lead(he.calendar.exists)))).toBeVisible();
  await expect(adminPage.getByTestId('calendar-link')).toHaveCount(0);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M06-Profile', '01-default');
  await adminPage.getByRole('button', { name: he.calendar.replace }).click();
  const replace = adminPage.getByRole('dialog', { name: he.calendar.replaceTitle });
  await expect(replace).toHaveCSS('opacity', '1');
  await expectNoViolations(adminPage);
  await replace.getByRole('button', { name: he.calendar.replaceConfirm }).click();
  await expect(link).toHaveText(FEED_PATH);
  expect(await link.innerText()).not.toBe(firstLink);

  // On a desktop, home carries the same card beside the status card (M02).
  if (testInfo.project.name.startsWith('desktop')) {
    await adminPage
      .getByRole('link', { name: navName('myShifts') })
      .first()
      .click();
    await expect(adminPage.getByRole('heading', { name: he.calendar.homeTitle })).toBeVisible();
  }
  await adminPage.context().close();
});
