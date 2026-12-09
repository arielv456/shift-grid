// Admin overview and manual assignment, on the emulators: on the period's
// page the admin sees the period at a glance and who hasn't completed, sends a reminder, fills a
// gap with a member the rules would stop (with a reason), assigns an eligible member after the server
// reports a rule that appeared meanwhile, and a regular member can't open any of it. The overview's old
// address still leads to the period's page. Screens are saved under e2e/screenshots, named like the
// design references.
import { expect, test, type Locator, type Page } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, dayShifts, expectNoViolations, joinAs, shot } from './flow-helpers.ts';
import { seedOpenPeriod } from './seed-period.ts';
import { testUser } from './sign-in-helper.ts';

const SCREEN = 'A01-Overview';
/** A toast stays 5 s (useToast); wait for it to go before a screenshot. */
const TOAST_GONE_MS = 10_000;

/** The text of an ICU message before its first value, for matching a label built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';

/** The link of an open shift on the period's board, in whichever layout is showing. */
const gapLink = (page: Page, shiftId: string): Locator =>
  page.locator(`a[href$="/shift/${shiftId}"]:visible`);
/** A period's own page. */
const PERIOD_PAGE = /\/admin\/periods\/[^/?]+$/;

test('an admin fills gaps from the overview, reminds, and a member is kept out @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const member = testUser(`assignee-${testInfo.project.name}`);
  const { adminPage, orgUrl, local } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';

  // Before any period the overview's old address leads to the periods list.
  await adminPage.goto(`${orgUrl}/admin/overview`);
  await expect(adminPage).toHaveURL(/\/admin\/periods$/);
  await expect(adminPage.getByText(he.periods.empty.title)).toBeVisible();

  // A member joins through the org's link and is approved.
  await adminPage.goto(`${orgUrl}/admin/members?tab=invites`);
  await adminPage.getByRole('button', { name: he.members.invites.new.title }).click();
  const newLink = adminPage.getByRole('dialog', { name: he.members.invites.new.title });
  await newLink.getByRole('button', { name: he.members.invites.new.create }).click();
  const memberLink = local(await adminPage.getByTestId('join-link').innerText());
  const memberPage = await joinAs(browser, memberLink, member, testInfo);
  await expect(memberPage.getByRole('heading', { name: he.join.pendingTitle })).toBeVisible();
  await adminPage.getByRole('tab').nth(1).click();
  await adminPage
    .getByRole('button', { name: new RegExp(member.name) })
    .first()
    .click();
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();

  // A period is open; the member picks the evening of the first day.
  const { shifts } = await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');
  const [first, second] = [...new Set(shifts.map((shift) => shift.date))];
  if (first === undefined || second === undefined) throw new Error('The period has too few days');
  await memberPage.goto(`${orgUrl}/board`);
  await memberPage.getByRole('tab', { name: he.board.all }).click();
  await dayShifts(memberPage, first).nth(1).click();
  await memberPage
    .getByRole('dialog', { name: he.board.pickTitle })
    .getByRole('button', { name: he.board.pick })
    .click();
  await expect(memberPage.getByText(he.board.saved)).toBeVisible();

  // A regular member can't open the overview or gap filling, and isn't offered them.
  await memberPage.goto(`${orgUrl}/admin/overview`);
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
  await expect(memberPage).not.toHaveURL(/admin/);
  await memberPage.goto(`${orgUrl}/admin/overview/shift/${first}-night`);
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
  await expect(memberPage.getByText(lead(he.overview.notCompleted))).toHaveCount(0);

  // The old overview address opens the period's page: the stage, the counts, the board, and the two
  // members who haven't completed, above the period's settings.
  await adminPage.goto(`${orgUrl}/admin/overview`);
  await expect(adminPage).toHaveURL(PERIOD_PAGE);
  await expect(adminPage.getByRole('heading', { level: 1, name: 'שבוע לדוגמה' })).toBeVisible();
  await expect(adminPage.getByRole('heading', { name: he.periods.settings.title })).toBeVisible();
  await expect(adminPage.getByText(lead(he.overview.stage.open))).toBeVisible();
  const pending = adminPage.getByRole('heading', { name: lead(he.overview.notCompleted) });
  await expect(pending).toHaveText(he.overview.notCompleted.replace('{count}', '2'));
  await expect(gapLink(adminPage, `${first}-evening`)).toHaveCount(0);
  await expect(gapLink(adminPage, `${first}-night`)).toHaveCount(1);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '01-overview', { isFullPage: true });

  // A reminder to everyone who hasn't completed; the server counts them again.
  await adminPage.getByRole('button', { name: he.overview.remindAll }).click();
  const remind = adminPage.getByRole('dialog', { name: he.overview.remind.title });
  await expect(remind).toHaveCSS('opacity', '1');
  await expect(remind.getByRole('checkbox')).toHaveCount(2);
  await expectNoViolations(adminPage);
  await remind.getByRole('button', { name: plural(he.overview.remind.send, 2) }).click();
  const sent = adminPage.getByText(plural(he.overview.remind.sent, 2));
  await expect(sent).toBeVisible();
  await expect(remind).toBeHidden();

  // Gap filling for the night right after the member's evening: the admin fits, the member doesn't (REST).
  await gapLink(adminPage, `${first}-night`).click();
  await expect(
    adminPage.getByRole('heading', { name: he.gap.eligible.replace('{count}', '1'), exact: true }),
  ).toBeVisible();
  const blocked = adminPage.getByRole('listitem').filter({ hasText: member.name });
  await expect(blocked).toContainText(lead(he.gap.why.REST));
  await expect(sent).toBeHidden({ timeout: TOAST_GONE_MS });
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '02-gap-filling', { isFullPage: true });

  // "Assign anyway" lists the rule it bends and takes a reason; the night is then staffed.
  await blocked.getByRole('button', { name: new RegExp(lead(he.gap.assignAnywayNamed)) }).click();
  const anyway = adminPage
    .getByRole('dialog', { name: new RegExp(lead(he.gap.anyway.title)) })
    .filter({ hasText: member.name });
  await expect(anyway).toHaveCSS('opacity', '1');
  await expect(anyway).toContainText(lead(he.gap.why.REST));
  await anyway.getByLabel(he.gap.anyway.reason).fill('אין מחליף');
  await expectNoViolations(adminPage);
  await anyway.getByRole('button', { name: he.gap.assignAnyway }).click();
  await expect(adminPage.getByText(lead(he.gap.saved))).toContainText(member.name);
  await expect(adminPage).toHaveURL(PERIOD_PAGE);
  await expect(gapLink(adminPage, `${first}-night`)).toHaveCount(0);
  await expect(pending).toHaveText(/1|0/);

  // A plain assignment where the server finds a rule the sheet didn't show: it asks again.
  await gapLink(adminPage, `${first}-day`).click();
  const eligible = adminPage.getByRole('button', { name: new RegExp(lead(he.gap.assignNamed)) });
  await eligible.first().click();
  const confirm = adminPage.getByRole('dialog', { name: new RegExp(lead(he.gap.confirm.title)) });
  await expect(confirm).toHaveCSS('opacity', '1');
  await adminPage.route('**/assignShift', (route) =>
    route.fulfill({
      json: {
        result: {
          ok: false,
          code: 'NEEDS_CONFIRM',
          warnings: [{ code: 'TOTAL_MAX', params: { max: 2 } }],
        },
      },
    }),
  );
  await confirm.getByRole('button', { name: he.gap.assign }).click();
  const asked = adminPage.getByRole('dialog', { name: new RegExp(lead(he.gap.anyway.title)) });
  await expect(asked).toContainText(he.gap.anyway.changed);
  await expect(asked).toContainText(he.gap.why.TOTAL_MAX.replace('{max}', '2'));
  await adminPage.unroute('**/assignShift');
  await asked.getByRole('button', { name: he.gap.assignAnyway }).click();
  await expect(adminPage).toHaveURL(PERIOD_PAGE);
  await expect(gapLink(adminPage, `${first}-day`)).toHaveCount(0);

  // The roster shows every week of the period, one table each, so the next day is there too.
  await expect(gapLink(adminPage, `${second}-day`)).toHaveCount(1);

  await memberPage.context().close();
  await adminPage.context().close();
});

/** The "other" branch of an ICU plural message with `#` filled in: "{count, plural, … other {# x}}". */
function plural(message: string, count: number): string {
  const other = /other \{(.*)\}\}$/.exec(message)?.[1] ?? message;
  return other.replace('#', String(count));
}
