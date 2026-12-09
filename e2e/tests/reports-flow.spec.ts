// Reports (A07), on the emulators: the admin opens the reports of an open period from the admin
// menu, sees a row per member and the shifts left empty, and saves the CSV for Excel (UTF-8 with a BOM,
// Hebrew headers). Screens are saved under e2e/screenshots, named like the design references.
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, openAdmin, shot } from './flow-helpers.ts';
import { seedOpenPeriod } from './seed-period.ts';

const SCREEN = 'A07-Reports';
const BOM = '﻿';
/** RFC 4180: a header with a quote mark (`סה"כ`) is quoted, its quote doubled. */
const cell = (text: string): string =>
  /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
/** The text of an ICU message before its first value, for matching text built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';

test('an admin reads the period report and saves it as CSV', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';
  await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');

  await adminPage.goto(`${orgUrl}/admin`);
  await openAdmin(adminPage, testInfo, he.nav.log);
  await adminPage.getByRole('link', { name: he.log.tabs.reports, exact: true }).click();
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.log })).toBeVisible();
  const table = adminPage.getByRole('table', { name: he.reports.membersTitle });
  await expect(table.getByRole('columnheader', { name: he.reports.column.status })).toBeVisible();
  // The admin is the one member: nothing picked yet, so the status says what is missing.
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table.getByText(lead(he.reports.statusMissing))).toBeVisible();
  await expect(adminPage.getByText(lead(he.reports.emptyTitle))).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '01-default');

  const [download] = await Promise.all([
    adminPage.waitForEvent('download'),
    adminPage.getByRole('button', { name: he.reports.exportCsv }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^report-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile(await download.path(), 'utf8');
  expect(
    csv.startsWith(`${BOM}${cell(he.reports.column.member)},${cell(he.reports.column.total)},`),
  ).toBe(true);
  expect(csv.split('\r\n')).toHaveLength(3);
});
