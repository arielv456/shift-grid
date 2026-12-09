// Rounds (design M02-Home): in a turns stage the member whose turn runs sees "your
// turn" with its countdown, gives the turn up through the sheet, and then sees their place in line and who
// picks now. The second member is a real one who joined through the org's link, so the server's walk to
// the next turn finds someone who can pick. Screens are named like the design references.
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, joinAs, shot } from './flow-helpers.ts';
import { activeMembers, seedOpenPeriod, setTurns } from './seed-period.ts';
import { testUser } from './sign-in-helper.ts';

/** `giveUpTurn` is a transaction on the Functions emulator; with every viewport at once it can be slow. */
const ACTION_MS = 20_000;
/** A toast stays 5 s (useToast); the waiting card is photographed once it has gone. */
const TOAST_GONE_MS = 10_000;

/** The text of an ICU message before its first value, for matching text built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';

test('a member gives up their turn and waits for the next one @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const member = testUser(`turns-${testInfo.project.name}`);
  const { adminPage, orgUrl, local } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';

  // A second member joins through the org's link and is approved.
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
  await memberPage.context().close();

  // The admin (a member too) has the first turn; the joined member the second.
  const members = await activeMembers(page.request, orgId);
  const joined = members.find((item) => item.name === member.name);
  const admin = members.find((item) => item.name !== member.name);
  expect(joined && admin).toBeTruthy();
  const { periodId } = await seedOpenPeriod(page.request, orgId, 'שבוע בתורות');
  await setTurns(page.request, orgId, periodId, [admin?.id ?? '', joined?.id ?? '']);

  await adminPage.goto(orgUrl);
  await expect(adminPage.getByRole('heading', { name: he.home.turn.title })).toBeVisible();
  await expect(
    adminPage.getByRole('timer', { name: new RegExp(lead(he.home.turn.leftMinutes)) }),
  ).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M02-Home', '05-your-turn');

  await adminPage.getByRole('button', { name: he.home.turn.giveUp }).click();
  const sheet = adminPage.getByRole('dialog', { name: he.home.turn.giveUpTitle });
  await expect(sheet).toHaveCSS('opacity', '1');
  await expectNoViolations(adminPage);
  await sheet.getByRole('button', { name: he.home.turn.giveUp }).click();
  const toast = adminPage.getByText(he.home.turn.givenUp);
  await expect(toast).toBeVisible({ timeout: ACTION_MS });

  // Round 2 runs in reverse, so the joined member's two turns come before the admin's next one.
  const place = adminPage.getByRole('heading', {
    name: he.home.turn.place.replace('{place}', '2'),
  });
  await expect(place).toBeVisible({ timeout: ACTION_MS });
  await expect(
    adminPage.getByText(new RegExp(lead(he.home.turn.expectedAfterToday))).first(),
  ).toContainText(member.name);
  await expect(toast).toBeHidden({ timeout: TOAST_GONE_MS });
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, 'M02-Home', '06-waiting-for-turn');
  await adminPage.context().close();
});
