// The join flow end to end, on the Auth, Firestore and Functions
// emulators: the super-admin creates an org, the first admin joins by the personal link and is linked at
// once, a member asks to join through the org's link, waits, and gets in when the admin approves; then the
// admin sets the org up. Along the way each screen is saved under e2e/screenshots, one file per
// viewport and theme.
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, joinAs, shot } from './flow-helpers.ts';
import { signInWithEmulator, testUser } from './sign-in-helper.ts';

/** The screen codes the screenshots are saved under. */
const SCREEN = {
  entry: 'M01-Auth',
  orgs: 'P01-Orgs',
  members: 'A04-Members',
  settings: 'A05-Settings',
  states: 'S01-States',
} as const;
test('an org is created, its first admin joins, and a member joins after approval', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const member = testUser(`member-${testInfo.project.name}`);
  const { adminPage, orgUrl, local } = await createOrg(page, browser, baseURL, testInfo);

  // The admin makes the org's join link.
  await adminPage.goto(`${orgUrl}/admin/members?tab=invites`);
  await adminPage.getByRole('button', { name: he.members.invites.new.title }).click();
  const newLink = adminPage.getByRole('dialog', { name: he.members.invites.new.title });
  await newLink.getByRole('button', { name: he.members.invites.new.create }).click();
  const memberLink = local(await adminPage.getByTestId('join-link').innerText());
  await expect(newLink).toBeHidden();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.members, '03-invites');

  // A member asks to join through it and waits for approval.
  const memberPage = await joinAs(browser, memberLink, member, testInfo);
  await expect(memberPage.getByRole('heading', { name: he.join.pendingTitle })).toBeVisible();
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.entry, '04-pending-approval');

  // The admin approves; the member's waiting page moves into the org by itself.
  await adminPage.getByRole('tab').nth(1).click();
  const approve = adminPage.getByRole('button', { name: new RegExp(member.name) }).first();
  await expect(approve).toBeVisible();
  await shot(adminPage, testInfo, SCREEN.members, '02-pending');
  await approve.click();
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
  // A plain member is offered no admin screens, and the address of one sends them home.
  await expect(memberPage.getByRole('link', { name: he.nav.members })).toHaveCount(0);
  await memberPage.goto(`${orgUrl}/admin/settings`);
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
  await shot(memberPage, testInfo, SCREEN.states, '05-empty');

  await adminPage.getByRole('tab').nth(0).click();
  await expect(adminPage.getByRole('link', { name: new RegExp(member.name) })).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.members, '01-members');

  await adminPage.context().close();
  await memberPage.context().close();
});

test('an admin completes the settings, builds the catalogue and manages a member', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const settings = `${orgUrl}/admin/settings`;
  const save = adminPage.getByRole('button', { name: he.action.save });

  // The required self-cancel cutoff: the notice stays until it is set.
  await adminPage.goto(`${settings}?section=swaps`);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.settings })).toBeVisible();
  await expect(adminPage.getByText(he.settings.incomplete.title)).toBeVisible();
  await shot(adminPage, testInfo, SCREEN.settings, '06-swaps-cancelling-and-reminders');
  await adminPage.getByLabel(he.settings.swaps.selfCancel).fill('12');
  await save.click();
  await expect(adminPage.getByText(he.state.saved)).toBeVisible();
  await expect(adminPage.getByText(he.settings.incomplete.title)).toHaveCount(0);
  await expectNoViolations(adminPage);

  // A qualification, a post that needs it, and a shift type on that post.
  await adminPage.goto(`${settings}?section=posts`);
  await adminPage.getByRole('button', { name: he.settings.qualifications.add }).click();
  let sheet = adminPage.getByRole('dialog', { name: he.settings.qualifications.new });
  await sheet.getByLabel(he.settings.catalogue.name).fill('Licence');
  await sheet.getByRole('button', { name: he.action.save }).click();
  await expect(adminPage.getByText('Licence')).toBeVisible();
  await adminPage.getByRole('button', { name: he.settings.posts.add }).click();
  sheet = adminPage.getByRole('dialog', { name: he.settings.posts.new });
  await sheet.getByLabel(he.settings.catalogue.name).fill('Gate');
  await sheet.getByRole('button', { name: 'Licence' }).click();
  await sheet.getByRole('button', { name: he.action.save }).click();
  await expect(adminPage.getByText('Gate')).toBeVisible();
  await expect(sheet).toBeHidden();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.settings, '03-posts-and-qualifications');

  await adminPage.goto(`${settings}?section=shiftTypes`);
  await adminPage.getByRole('button', { name: he.settings.shiftTypes.add }).click();
  sheet = adminPage.getByRole('dialog', { name: he.settings.shiftTypes.new });
  await sheet.getByLabel(he.settings.shiftTypes.start).fill('06:00');
  await sheet.getByLabel(he.settings.shiftTypes.end).fill('14:00');
  await sheet.getByLabel(he.settings.catalogue.name).fill('Morning');
  await sheet.getByRole('button', { name: he.recurring.save }).click();
  // A table on a desktop, a list on a phone: the visible one names the shift and its hours.
  // The name inside the label is wrapped in Unicode isolates, so it is matched as a word.
  await expect(adminPage.getByRole('button', { name: /Morning/ })).toBeVisible();
  await expect(adminPage.getByText('06:00–14:00').filter({ visible: true })).toBeVisible();
  await expect(sheet).toBeHidden();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.settings, '04-shift-types');

  for (const [section, state] of [
    ['', '01-general'],
    ['categories', '02-categories'],
    ['holidays', '05-holidays-and-shabbat'],
    ['rules', '07-default-rules'],
  ] as const) {
    await adminPage.goto(section === '' ? settings : `${settings}?section=${section}`);
    await expect(adminPage.getByRole('navigation', { name: he.nav.settings })).toBeVisible();
    await expect(adminPage.getByRole('heading', { level: 2 }).first()).toBeVisible();
    await expectNoViolations(adminPage);
    await shot(adminPage, testInfo, SCREEN.settings, state);
  }

  // A member with no login: added, given the qualification, then removed from the org.
  await adminPage.goto(`${orgUrl}/admin/members`);
  await adminPage.getByRole('button', { name: he.members.add.open }).click();
  sheet = adminPage.getByRole('dialog', { name: he.members.add.title });
  await sheet.getByLabel(he.members.field.name).fill('Guard One');
  await sheet.getByRole('button', { name: he.members.add.save }).click();
  await adminPage.getByRole('link', { name: /Guard One/ }).click();
  await expect(adminPage.getByRole('heading', { level: 2, name: 'Guard One' })).toBeVisible();
  await adminPage.getByRole('button', { name: 'Licence' }).click();
  await save.click();
  await expect(adminPage.getByText(he.state.saved)).toBeVisible();
  await expect(adminPage.getByRole('button', { name: 'Licence' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.members, '04-edit-member');
  await adminPage.getByRole('button', { name: he.members.remove.open }).click();
  const removal = adminPage.getByRole('dialog');
  await expect(removal).toHaveCSS('opacity', '1');
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.members, '05-remove-member');
  await removal.getByRole('button', { name: he.members.remove.remove }).click();
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.members })).toBeVisible();
  await expect(adminPage.getByRole('link', { name: /Guard One/ })).toHaveCount(0);
  // The sheet's own history entry left first, so `replace` dropped the removed member's page.
  await adminPage.goBack();
  await expect(adminPage).toHaveURL(/\/admin\/members$/);

  await adminPage.context().close();
});

test('a link that does not exist explains itself and asks for a new one @smoke', async ({
  page,
}, testInfo) => {
  await signInWithEmulator(page);
  await page.goto('/join/v1_AAAAAAAAAAAAAAAAAAAAAA');
  await expect(page.getByRole('heading', { name: he.join.expiredTitle })).toBeVisible();
  await expectNoViolations(page);
  await shot(page, testInfo, SCREEN.entry, '05-link-expired');
});
