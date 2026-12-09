// Profile (M06), on the emulators: a member sets their name, a notification choice and
// the theme on their own page, then leaves the org; the only admin is kept from leaving and from deleting
// the account, with the reason. Screens are saved under e2e/screenshots, named like the design references.
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, joinAs, navName, shot } from './flow-helpers.ts';
import { testUser } from './sign-in-helper.ts';

const SCREEN = 'M06-Profile';
/** The text of an ICU message before its first value, for matching text built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';

test('a member edits their profile and leaves; the only admin cannot', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const member = testUser(`profile-${testInfo.project.name}`);
  const { adminPage, orgUrl, local } = await createOrg(page, browser, baseURL, testInfo);

  await adminPage.goto(`${orgUrl}/admin/members?tab=invites`);
  await adminPage.getByRole('button', { name: he.members.invites.new.title }).click();
  const newLink = adminPage.getByRole('dialog', { name: he.members.invites.new.title });
  await newLink.getByRole('button', { name: he.members.invites.new.create }).click();
  const memberLink = local(await adminPage.getByTestId('join-link').innerText());
  const memberPage = await joinAs(browser, memberLink, member, testInfo);
  await adminPage.goto(`${orgUrl}/admin`);
  await adminPage
    .getByRole('button', { name: new RegExp(`^${he.dashboard.approve}: .*${member.name}`) })
    .click();
  await adminPage
    .getByRole('dialog', { name: he.dashboard.confirm.approveJoin })
    .getByRole('button', { name: he.dashboard.approve, exact: true })
    .click();
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();

  // The member's own page: the name is saved when the field is left.
  await memberPage
    .getByRole('link', { name: navName('more') })
    .first()
    .click();
  await expect(memberPage.getByRole('heading', { level: 1, name: he.profile.title })).toBeVisible();
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN, '01-default', { isFullPage: true });
  const nameField = memberPage.getByLabel(he.profile.name);
  await nameField.fill('שם בדיקה חדש');
  await nameField.blur();
  await expect(memberPage.getByText(he.state.saved)).toBeVisible();

  // A notification choice is saved on tap; push for one's own shift stays locked on.
  // A grid of checkboxes, one row per group.
  const groupRow = (page: typeof memberPage, title: string) =>
    page.getByRole('row', { name: new RegExp(title) });
  const swapEmail = groupRow(memberPage, he.profile.group.swaps.title).getByRole('checkbox', {
    name: new RegExp(he.profile.email),
  });
  await expect(swapEmail).toBeChecked();
  await swapEmail.click();
  // The toggle shows the new value at the press, read once without waiting; before, it kept the old
  // value until the listener brought the save, and a second tap sent the same change again.
  expect(await swapEmail.isChecked()).toBe(false);
  await expect(swapEmail).toHaveAttribute('aria-disabled', 'false');
  await expect(swapEmail).not.toBeChecked();
  await expect(
    groupRow(memberPage, he.profile.group.myShifts.title).getByText(he.profile.pushAlways),
  ).toBeVisible();
  // The admin group is not offered to a member.
  // Reminders can be turned on for this device from here, on a computer as on a phone.
  await expect(memberPage.getByText(he.profile.device.title)).toBeVisible();
  await expect(groupRow(memberPage, he.profile.group.admin.title)).toHaveCount(0);

  // The theme follows the choice on this device.
  await memberPage.getByRole('button', { name: he.profile.themeDark }).click();
  await expect(memberPage.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
  await memberPage.getByRole('button', { name: he.profile.themeSystem }).click();

  // Leaving: a confirmation that explains, then the member is out of the org.
  await memberPage.getByRole('button', { name: new RegExp(lead(he.profile.leave)) }).click();
  const leave = memberPage.getByRole('dialog', { name: new RegExp(lead(he.profile.leaveTitle)) });
  await expect(leave.getByText(he.profile.leaveText)).toBeVisible();
  await expect(leave).toHaveCSS('opacity', '1');
  await expectNoViolations(memberPage);
  await leave.getByRole('button', { name: he.profile.leaveConfirm }).click();
  await expect(memberPage.getByRole('heading', { name: he.join.noOrgTitle })).toBeVisible();

  // The admin's page shows the admin group; the only admin can neither leave nor delete the account.
  await adminPage.goto(`${orgUrl}/more`);
  await expect(groupRow(adminPage, he.profile.group.admin.title)).toBeVisible();
  await adminPage.getByRole('button', { name: new RegExp(lead(he.profile.leave)) }).click();
  const adminLeave = adminPage.getByRole('dialog', {
    name: new RegExp(lead(he.profile.leaveTitle)),
  });
  await adminLeave.getByRole('button', { name: he.profile.leaveConfirm }).click();
  await expect(adminLeave.getByText(he.profile.lastAdmin)).toBeVisible();
  await adminLeave.getByRole('button', { name: he.action.back }).click();
  await adminPage.getByRole('button', { name: he.profile.deleteAccount }).click();
  const deletion = adminPage.getByRole('dialog', { name: he.profile.deleteTitle });
  await expect(deletion.getByText(he.profile.deleteText)).toBeVisible();
  await expect(deletion).toHaveCSS('opacity', '1');
  await expectNoViolations(adminPage);
  await deletion.getByRole('button', { name: he.profile.deleteConfirm }).click();
  await expect(deletion.getByText(he.profile.deleteLastAdmin)).toBeVisible();
});
