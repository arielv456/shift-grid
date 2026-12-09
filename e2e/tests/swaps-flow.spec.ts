// Swaps and giveaways, on the emulators: a member proposes an exchange from
// the swaps screen and the other side accepts it; then, once cancelling is closed, the member gives a
// shift away from its sheet, another member takes it and, since the giver ends up short of a minimum
// (giveawayBelowMin: admin), an admin approves the take. Screens are named like the design references.
import { expect, test, type Locator, type Page } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, joinAs, navName, shot, dayShifts } from './flow-helpers.ts';
import { seedOpenPeriod, setOrgSetting, setStage } from './seed-period.ts';
import { testUser } from './sign-in-helper.ts';

const SCREEN = { swaps: 'M05-Swaps', myShift: 'M07-MyShift' } as const;
/**
 * A swap action is a transaction on the Functions emulator; with every viewport running at once it can take
 * longer than the default 5 s to answer, so its answer gets more time.
 */
const ACTION_MS = 20_000;

/** The text of an ICU message before its first value, for matching a label built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';

/** Picks one shift from the board through the confirm sheet. */
async function pick(page: Page, shift: Locator): Promise<void> {
  await shift.click();
  await page
    .getByRole('dialog', { name: he.board.pickTitle })
    .getByRole('button', { name: he.board.pick })
    .click();
  await expect(shift).toHaveAccessibleName(new RegExp(he.board.mine));
}

test('members exchange a shift, give one away, and an admin approves the take @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const label = testInfo.project.name;
  const member = testUser(`swapper-${label}`);
  const adminName = `Test admin-${label}`;
  const { adminPage, orgUrl, local } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';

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

  // A period opens; the member picks the first evening and the third morning, the admin the fifth night.
  const { periodId, shifts } = await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');
  const [first, , third, , fifth] = [...new Set(shifts.map((shift) => shift.date))];
  if (first === undefined || third === undefined || fifth === undefined) {
    throw new Error('The seeded period has fewer days than the flow needs');
  }
  await memberPage.goto(`${orgUrl}/board`);
  await pick(memberPage, dayShifts(memberPage, first).nth(1));
  await pick(memberPage, dayShifts(memberPage, third).first());
  await adminPage.goto(`${orgUrl}/board`);
  await pick(adminPage, dayShifts(adminPage, fifth).nth(2));

  // The member proposes their evening for the admin's night ("propose a swap").
  await memberPage.getByRole('link', { name: he.nav.swaps }).first().click();
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.swaps })).toBeVisible();
  await expect(memberPage.getByText(he.swaps.emptyTitle)).toBeVisible();
  // Proposing is no tab of its own: the line under the tabs opens the choice of one's shifts.
  await memberPage.getByRole('button', { name: he.swaps.proposeStart }).click();
  await memberPage
    .getByRole('region', { name: he.swaps.proposeTitle })
    .getByRole('button')
    .first()
    .click();
  await expect(memberPage).toHaveURL(/shift=/);
  const candidate = memberPage.getByRole('button', { name: new RegExp(adminName) });
  await expect(candidate).toContainText(he.swaps.fitsShort);
  await candidate.click();
  await expect(candidate).toHaveAttribute('aria-pressed', 'true');
  await expect(memberPage.getByText(he.swaps.chooseFirst)).toHaveCount(0);
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.swaps, '03-propose-a-swap');
  await memberPage.getByRole('button', { name: he.swaps.send }).click();
  await expect(memberPage).toHaveURL(/tab=requests/, { timeout: ACTION_MS });
  // Names in copy are wrapped in direction marks, so they are matched as a part of the text.
  await expect(memberPage.getByRole('heading', { name: new RegExp(adminName) })).toBeVisible();

  // The admin sees the request live, with their own side pre-checked, and accepts it.
  await adminPage.getByRole('link', { name: he.nav.swaps }).first().click();
  const incoming = adminPage.getByRole('article').filter({
    has: adminPage.getByRole('heading', { name: new RegExp(member.name) }),
  });
  await expect(incoming).toContainText(he.swaps.fits);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.swaps, '01-requests');
  await incoming.getByRole('button', { name: he.swaps.accept }).click();
  await expect(adminPage.getByText(he.swaps.toast.done)).toBeVisible({ timeout: ACTION_MS });

  // Both sides see it done in their history, with the other side's name.
  const history = (on: Page, name: string): Locator =>
    on
      .getByRole('listitem')
      .filter({ hasText: new RegExp(`${lead(he.swaps.historyExchange)}.*${name}`) });
  await expect(history(memberPage, adminName)).toContainText(he.swaps.status.done);
  await expect(history(adminPage, member.name)).toContainText(he.swaps.status.done);

  // Cancelling closes (a manual stage), and the org lets a giveaway that leaves a minimum short wait for
  // an admin. The cannot-cancel sheet offers the swap ways instead.
  await setStage(page.request, orgId, periodId, { method: 'manual', fromHours: -1, toHours: 24 });
  await setOrgSetting(page.request, orgId, 'giveawayBelowMin', 'admin');
  await memberPage
    .getByRole('link', { name: navName('myShifts') })
    .first()
    .click();
  await memberPage
    .getByRole('button', { name: new RegExp(lead(he.shift.cancelNamed)) })
    .first()
    .click();
  const cantCancel = memberPage.getByRole('dialog', { name: he.shift.cantCancelTitle });
  await expect(cantCancel).toHaveCSS('opacity', '1');
  await expect(cantCancel.getByRole('button', { name: he.shift.giveAway })).toBeVisible();
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.myShift, '03-cancel-not-allowed');
  await cantCancel.getByRole('button', { name: he.shift.giveAway }).click();
  const giveAway = memberPage.getByRole('dialog', { name: he.swaps.giveAwayTitle });
  await expect(giveAway).toContainText(he.swaps.giveAwayNeedsAdmin);
  await expect(giveAway).toHaveCSS('opacity', '1');
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.myShift, '02-give-away');
  await giveAway.getByRole('button', { name: he.swaps.giveAwayConfirm }).click();
  await expect(memberPage).toHaveURL(/\/swaps/, { timeout: ACTION_MS });
  await expect(memberPage.getByRole('heading', { name: he.swaps.givenAway })).toBeVisible();

  // The admin finds it on the open-shifts board and takes it; the take waits for approval.
  await adminPage.getByRole('tab', { name: he.swaps.tab.open }).click();
  const take = adminPage.getByRole('button', { name: new RegExp(lead(he.swaps.takeNamed)) });
  await expect(take).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.swaps, '02-open-shifts');
  await take.click();
  await adminPage
    .getByRole('dialog', { name: he.swaps.takeTitle })
    .getByRole('button', { name: he.swaps.takeConfirm })
    .click();
  await expect(adminPage.getByText(he.swaps.toast.takeWaiting)).toBeVisible({ timeout: ACTION_MS });

  // The admin approves it from the requests tab; the giver's history shows it done.
  await adminPage.getByRole('tab', { name: he.swaps.tab.requests }).click();
  const approval = adminPage.getByRole('article').filter({
    has: adminPage.getByRole('heading', {
      name: new RegExp(`${adminName}.*${member.name}`),
    }),
  });
  await expectNoViolations(adminPage);
  await approval.getByRole('button', { name: he.swaps.approve }).click();
  await expect(adminPage.getByText(he.swaps.toast.approved)).toBeVisible({ timeout: ACTION_MS });
  await expect(
    memberPage.getByText(new RegExp(lead(he.swaps.historyGiveaway).trim())).first(),
  ).toBeVisible();

  // Once the swap window has closed (a cutoff longer than the time left), the sheet offers only the admins.
  await setOrgSetting(page.request, orgId, 'swapCutoffHours', 24 * 30);
  await memberPage
    .getByRole('link', { name: navName('myShifts') })
    .first()
    .click();
  await memberPage
    .getByRole('button', { name: new RegExp(lead(he.shift.cancelNamed)) })
    .first()
    .click();
  const closed = memberPage.getByRole('dialog', { name: he.shift.cantCancelTitle });
  await expect(closed).toContainText(he.shift.askAdmins);
  await expect(closed.getByRole('button', { name: he.shift.giveAway })).toHaveCount(0);
  await expect(closed.getByRole('button', { name: he.shift.proposeSwap })).toHaveCount(0);

  await memberPage.context().close();
  await adminPage.context().close();
});
