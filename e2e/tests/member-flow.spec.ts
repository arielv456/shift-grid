// Picking end to end, on the emulators: a member picks a shift by keyboard and
// undoes it, is blocked with the rule's reason and offered the shifts they can pick, sees a place taken by
// another member change live within 2 seconds and read why it is full, cancels, and can pick nothing
// while offline. Screens are saved under e2e/screenshots, named like the design references.
import { expect, test, type Locator, type Page } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, joinAs, navName, shot, dayShifts } from './flow-helpers.ts';
import { seedOpenPeriod, writeUnreadableShift } from './seed-period.ts';
import { testUser } from './sign-in-helper.ts';

const SCREEN = { home: 'M02-Home', board: 'M03-Board', states: 'S01-States' } as const;
/** A shift taken by someone else updates within 2 seconds. */
const LIVE_MS = 2_000;
/** A toast stays 5 s (useToast); wait for it to go before the next one is expected. */
const TOAST_GONE_MS = 10_000;
/** Longer than the toast's 5 s: a focused undo button must keep it on screen (WCAG 2.2.1). */
const TOAST_HELD_MS = 6_500;

/** The text of an ICU message before its first value, for matching a label built from it. */
const lead = (message: string): string => message.split('{')[0] ?? '';

/** Moves the focus with Tab until `target` has it, as a keyboard user would. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let step = 0; step < 40; step += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('The element never got the focus by Tab');
}

test('a member picks by keyboard, is blocked with a reason, sees a place go live, and cancels @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const member = testUser(`picker-${testInfo.project.name}`);
  const { adminPage, orgUrl, orgName, local } = await createOrg(page, browser, baseURL, testInfo);
  const orgId = new URL(orgUrl).pathname.split('/')[2] ?? '';

  // Before any period, home says there is none.
  await expect(adminPage.getByRole('heading', { name: he.home.none.title })).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.home, '10-no-period');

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

  // Before any period, a member reads that a notice comes when picking opens, and where to check it.
  await expect(memberPage.getByText(he.home.none.notify)).toBeVisible();
  await expect(memberPage.getByRole('link', { name: he.home.none.toNotifications })).toBeVisible();
  await expect(memberPage.getByRole('link', { name: he.home.none.admin.start })).toHaveCount(0);

  // A period opens for picking.
  const { periodId, shifts } = await seedOpenPeriod(page.request, orgId, 'שבוע לדוגמה');
  const [first, , third, , , sixth] = [...new Set(shifts.map((shift) => shift.date))];
  if (first === undefined || third === undefined || sixth === undefined) {
    throw new Error('The seeded period has fewer days than the flow needs');
  }

  // Home: nothing picked yet; the button for the missing quota opens the board filtered to it.
  await expect(memberPage.getByRole('heading', { name: he.home.headline.none })).toBeVisible();
  await memberPage.getByRole('link', { name: new RegExp(lead(he.home.ctaQuota)) }).click();
  await expect(memberPage.getByRole('heading', { level: 1, name: he.nav.board })).toBeVisible();
  await expect(memberPage).toHaveURL(/filter=/);
  await memberPage.getByRole('tab', { name: he.board.all }).click();
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.board, '01-normal');

  // Picking by keyboard only: the evening shift of the first day.
  const evening = dayShifts(memberPage, first).nth(1);
  await tabTo(memberPage, evening);
  await memberPage.keyboard.press('Enter');
  const confirm = memberPage.getByRole('dialog', { name: he.board.pickTitle });
  await expect(confirm).toHaveCSS('opacity', '1');
  await expectNoViolations(memberPage);
  await tabTo(memberPage, confirm.getByRole('button', { name: he.board.pick }));
  await memberPage.keyboard.press('Enter');
  await expect(memberPage.getByText(he.board.saved)).toBeVisible();
  await expect(evening).toHaveAccessibleName(new RegExp(he.board.mine));

  // Undo is a normal cancel; the place is free again. While the undo button has focus the toast waits.
  // Then the pick is made for real.
  const undo = memberPage.getByRole('button', { name: he.board.undo });
  await undo.focus();
  await memberPage.waitForTimeout(TOAST_HELD_MS);
  await expect(undo).toBeVisible();
  await memberPage.keyboard.press('Enter');
  await expect(memberPage.getByText(he.board.undone)).toBeVisible();
  await expect(evening).not.toHaveAccessibleName(new RegExp(he.board.mine));
  await expect(memberPage.getByText(he.board.undone)).toBeHidden({ timeout: TOAST_GONE_MS });
  await evening.click();
  await confirm.getByRole('button', { name: he.board.pick }).click();
  await expect(evening).toHaveAccessibleName(new RegExp(he.board.mine));

  // The member's own shift on the board can be added to a calendar.
  await expect(memberPage.getByText(he.board.saved)).toBeHidden({ timeout: TOAST_GONE_MS });
  await evening.click();
  const own = memberPage.getByRole('dialog', { name: he.shift.cancelTitle });
  await expect(own).toHaveCSS('opacity', '1');
  await own.getByRole('button', { name: he.calendar.add }).click();
  const calendar = memberPage.getByRole('dialog', { name: he.calendar.add });
  await expect(calendar.getByRole('link', { name: new RegExp(he.calendar.google) })).toBeVisible();
  // "Back" returns to the shift's own sheet, which is then closed.
  await calendar.getByRole('button', { name: he.action.back }).click();
  await expect(calendar).toBeHidden();
  await own.getByRole('button', { name: he.shift.keep }).click();
  await expect(own).toBeHidden();

  // The night right after it is blocked, and says which rule and what to do instead.
  const night = dayShifts(memberPage, first).nth(2);
  await expect(night).toHaveAccessibleName(new RegExp(he.board.reason.REST));
  await night.click();
  const blocked = memberPage.getByRole('dialog', { name: he.board.title.REST });
  await expect(blocked).toContainText('14:00–22:00');
  await expectNoViolations(memberPage);
  await blocked.getByRole('button', { name: he.board.showAvailable }).click();
  await expect(memberPage).toHaveURL(/filter=available/);
  await expect(night).toHaveCount(0);

  // Another member's board changes within 2 seconds when the member takes a place, and says it is full.
  await adminPage.goto(`${orgUrl}/board`);
  const morning = dayShifts(adminPage, third).first();
  await expect(morning).not.toHaveAccessibleName(new RegExp(he.board.reason.FULL));
  await memberPage.getByRole('tab', { name: he.board.all }).click();
  await dayShifts(memberPage, third).first().click();
  await confirm.getByRole('button', { name: he.board.pick }).click();
  await expect(memberPage.getByText(he.board.saved)).toBeVisible();
  await expect(morning).toHaveAccessibleName(new RegExp(he.board.reason.FULL), {
    timeout: LIVE_MS,
  });
  await morning.click();
  await expect(adminPage.getByRole('dialog', { name: he.board.title.FULL })).toBeVisible();
  await adminPage.getByRole('button', { name: he.shift.close }).click();

  // Two shifts make the period complete.
  await memberPage
    .getByRole('link', { name: navName('myShifts') })
    .first()
    .click();
  await expect(memberPage.getByRole('heading', { name: he.home.headline.complete })).toBeVisible();
  // Complete: the quota list folds behind a toggle, so "my shifts" comes first.
  await memberPage.getByRole('button', { name: he.home.quotasShow }).click();
  await expect(memberPage.getByRole('button', { name: he.home.quotasHide })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(memberPage.getByText(he.board.saved)).toBeHidden({ timeout: TOAST_GONE_MS });
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.home, '03-completed');

  // The board of a complete member: every other shift says why it is closed, and "can pick" is empty.
  await memberPage
    .getByRole('link', { name: navName('board') })
    .first()
    .click();
  await memberPage.getByRole('tab', { name: he.board.all }).click();
  await expect(dayShifts(memberPage, first).first()).toBeVisible();
  await shot(memberPage, testInfo, SCREEN.board, '03-completed');
  await memberPage.getByRole('tab', { name: he.board.available }).click();
  await expect(memberPage.getByText(he.board.emptyTitle, { exact: true })).toBeVisible();
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.board, '02-empty');
  await memberPage
    .getByRole('link', { name: navName('myShifts') })
    .first()
    .click();

  // Cancelling one of them.
  await memberPage
    .getByRole('button', { name: new RegExp(lead(he.shift.cancelNamed)) })
    .first()
    .click();
  const cancel = memberPage.getByRole('dialog', { name: he.shift.cancelTitle });
  await expect(cancel).toHaveCSS('opacity', '1');
  await expectNoViolations(memberPage);
  await cancel.getByRole('button', { name: he.shift.cancelConfirm }).click();
  await expect(memberPage.getByText(he.shift.cancelled)).toBeVisible();
  await expect(memberPage.getByRole('heading', { name: he.home.headline.complete })).toHaveCount(0);
  await expect(memberPage.getByText(he.shift.cancelled)).toBeHidden({ timeout: TOAST_GONE_MS });
  await shot(memberPage, testInfo, SCREEN.home, '01-open');

  // Offline: the last data stays, the bar says why nothing can be picked, and the button is off.
  await memberPage.context().setOffline(true);
  await expect(memberPage.getByText(he.state.offline)).toBeVisible();
  await shot(memberPage, testInfo, SCREEN.states, '03-offline');
  await memberPage
    .getByRole('link', { name: navName('board') })
    .first()
    .click();
  // An evening far from the member's shift, so no rule stands in the way.
  await dayShifts(memberPage, sixth).nth(1).click();
  await expect(confirm.getByRole('button', { name: he.board.pick })).toBeDisabled();
  await memberPage.context().setOffline(false);

  // The last place goes to someone else between opening the sheet and confirming.
  await memberPage.route('**/pickShift', (route) =>
    route.fulfill({ json: { result: { ok: false, code: 'FULL', configChanged: false } } }),
  );
  await confirm.getByRole('button', { name: he.board.pick }).click();
  const taken = memberPage.getByRole('dialog', { name: he.board.takenTitle });
  await expect(taken).toBeVisible();
  await expectNoViolations(memberPage);
  await taken.getByRole('button', { name: he.board.toBoard }).click();
  await memberPage.unroute('**/pickShift');

  // BUSY every time: the same request is sent four times, then "try again".
  const sent: string[] = [];
  await memberPage.route('**/pickShift', async (route) => {
    const body = route.request().postDataJSON() as { data: { requestId: string } };
    sent.push(body.data.requestId);
    await route.fulfill({ json: { result: { ok: false, code: 'BUSY' } } });
  });
  await dayShifts(memberPage, sixth).nth(1).click();
  await confirm.getByRole('button', { name: he.board.pick }).click();
  await expect(confirm.getByRole('button', { name: he.state.retry })).toBeVisible();
  expect(sent).toHaveLength(4);
  expect(new Set(sent).size).toBe(1);
  await memberPage.unroute('**/pickShift');
  await confirm.getByRole('button', { name: he.board.back }).click();
  await dayShifts(memberPage, sixth).nth(1).click();

  // A server that no longer accepts this build: every screen shows the refresh banner.
  await memberPage.route('**/pickShift', (route) =>
    route.fulfill({ json: { result: { ok: false, code: 'STALE_CLIENT' } } }),
  );
  await confirm.getByRole('button', { name: he.board.pick }).click();
  await expect(memberPage.getByText(he.state.updateText)).toBeVisible();
  await expect(memberPage.getByRole('button', { name: he.state.refresh }).first()).toBeVisible();
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.states, '04-update-needed');
  await memberPage.unroute('**/pickShift');
  await memberPage.reload();
  await expect(memberPage.getByText(he.state.updateText)).toHaveCount(0);

  // Data the client can't read: the error state with a retry, never a half-drawn board.
  await writeUnreadableShift(page.request, orgId, periodId);
  await expect(memberPage.getByText(he.state.errorTitle)).toBeVisible();
  await expect(memberPage.getByRole('button', { name: he.state.retry })).toBeVisible();
  await expectNoViolations(memberPage);
  await shot(memberPage, testInfo, SCREEN.states, '02-error');

  // The super-admin disables the org: the member's screen closes on it, with nothing of the org shown.
  await page.goto('/platform/orgs');
  const row = page.locator('section', { hasText: orgName }).last();
  await row.getByRole('button', { name: he.platform.disable }).click();
  await page.getByRole('dialog').getByRole('button', { name: he.platform.disable }).click();
  await expect(memberPage.getByRole('heading', { name: he.state.disabledTitle })).toBeVisible();
  await expect(memberPage.getByRole('heading', { name: he.nav.board })).toHaveCount(0);
  await expectNoViolations(memberPage);

  await memberPage.context().close();
  await adminPage.context().close();
});
