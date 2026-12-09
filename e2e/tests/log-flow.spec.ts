// The admin dashboard and the log, on the emulators: two people ask to join;
// the "ניהול" badge counts them, the admin declines one and approves the other from "מחכה לטיפול" through
// a confirm sheet, the badge is gone at 0, and the approval is in the audit log by name, which filters by
// action. A regular member has no admin tab and no badge. Screens are saved under e2e/screenshots.
import { expect, test, type Page } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, joinAs, openAdmin, shot } from './flow-helpers.ts';
import { testUser } from './sign-in-helper.ts';

const SCREEN = 'A06-Approvals';
const DASHBOARD = 'A00-Dashboard';

/** The "other" branch of an ICU plural message with `#` filled in. */
function plural(message: string, count: number): string {
  const other = /other \{(.*)\}\}$/.exec(message)?.[1] ?? message;
  return other.replace('#', String(count));
}

/** The admin item that carries the badge: the side menu's dashboard on a desktop, the tab on a phone. */
const badged = (page: Page, isDesktop: boolean) =>
  page.getByRole('link', { name: new RegExp(`^${isDesktop ? he.nav.dashboard : he.nav.admin}`) });

test('an admin answers join requests on the dashboard and finds them in the log @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const isDesktop = testInfo.project.name.startsWith('desktop');
  const first = testUser(`asks-${testInfo.project.name}`);
  const second = testUser(`declined-${testInfo.project.name}`);
  const { adminPage, orgUrl, local } = await createOrg(page, browser, baseURL, testInfo);

  // Two people ask to join through the org's link.
  await adminPage.goto(`${orgUrl}/admin/members?tab=invites`);
  await adminPage.getByRole('button', { name: he.members.invites.new.title }).click();
  const newLink = adminPage.getByRole('dialog', { name: he.members.invites.new.title });
  await newLink.getByRole('button', { name: he.members.invites.new.create }).click();
  const memberLink = local(await adminPage.getByTestId('join-link').innerText());
  const firstPage = await joinAs(browser, memberLink, first, testInfo);
  const secondPage = await joinAs(browser, memberLink, second, testInfo);
  await expect(firstPage.getByRole('heading', { name: he.join.pendingTitle })).toBeVisible();

  // The dashboard: the badge and "waiting for you" count both requests.
  await openAdmin(adminPage, testInfo, he.nav.dashboard);
  await expect(
    adminPage.getByRole('heading', { level: 1, name: he.dashboard.title }),
  ).toBeVisible();
  await expect(
    adminPage.getByRole('heading', { name: he.dashboard.waiting.replace('{count}', '2') }),
  ).toBeVisible();
  await expect(badged(adminPage, isDesktop)).toHaveAccessibleName(
    new RegExp(plural(he.nav.waiting, 2)),
  );
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, DASHBOARD, '01-waiting', { isFullPage: true });

  // Decline one: the confirm sheet names them; the server answers and the row leaves.
  await adminPage
    .getByRole('button', { name: new RegExp(`^${he.dashboard.decline}: .*${second.name}`) })
    .click();
  const decline = adminPage.getByRole('dialog', { name: he.dashboard.confirm.declineJoin });
  await expect(decline).toContainText(second.name);
  await expect(decline).toHaveCSS('opacity', '1');
  await expectNoViolations(adminPage);
  await decline.getByRole('button', { name: he.dashboard.decline, exact: true }).click();
  await expect(decline).toBeHidden();
  await expect(adminPage.getByRole('listitem').filter({ hasText: second.name })).toHaveCount(0);

  // Approve the other: the member is let in, and nothing waits any more — the badge is gone.
  await adminPage
    .getByRole('button', { name: new RegExp(`^${he.dashboard.approve}: .*${first.name}`) })
    .click();
  const approve = adminPage.getByRole('dialog', { name: he.dashboard.confirm.approveJoin });
  await approve.getByRole('button', { name: he.dashboard.approve, exact: true }).click();
  await expect(approve).toBeHidden();
  await expect(
    adminPage.getByRole('heading', { name: he.dashboard.waiting.split('(')[0] ?? '' }),
  ).toHaveCount(0);
  await expect(firstPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
  await expect(badged(adminPage, isDesktop)).not.toHaveAccessibleName(/,/);

  // A regular member has no admin tab, and so no badge.
  await expect(firstPage.getByRole('link', { name: new RegExp(`^${he.nav.admin}`) })).toHaveCount(
    0,
  );

  // Log: the approval is there, by name; filtering by another action hides it.
  await openAdmin(adminPage, testInfo, he.nav.log);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.log })).toBeVisible();
  const approved = adminPage.getByRole('listitem').filter({
    hasText: he.log.action.member.approve,
  });
  await expect(approved).toHaveCount(1);
  await expect(approved).toContainText(first.name);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN, '02-log');
  await adminPage
    .getByLabel(he.log.filter.action)
    .selectOption({ label: he.log.action.member.requestJoin });
  await expect(adminPage.getByRole('listitem').filter({ hasText: first.name })).toHaveCount(1);
  await expect(approved).toHaveCount(0);

  await firstPage.context().close();
  await secondPage.context().close();
  await adminPage.context().close();
});
