// The period editor end to end, on the emulators: an admin with a post and
// a shift type creates a weekly period, goes through its four steps — chooses how members get
// shifts, edits the rules, sees the shifts, sees publishing blocked by the check until the self-cancel
// cutoff is set — publishes, and gives a member their own limits for the period. Screens are
// saved under e2e/screenshots, named like the design references (A03-Period, A08-Periods).
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { createOrg, expectNoViolations, openAdmin, shot } from './flow-helpers.ts';

const SCREEN = { period: 'A03-Period', periods: 'A08-Periods' } as const;
/** A toast stays 5 s (useToast); the screenshots are taken once it is gone, like the references. */
const TOAST_GONE_MS = 10_000;

/** Matches a label made from an ICU message, by its text before the first value. */
const startsWith = (message: string): RegExp => new RegExp(`^${message.split('{')[0] ?? ''}`);
/**
 * A step's row on the period's page: "{number}. {name}" and its status, the values wrapped in Unicode
 * isolates by t() (U+2068 … U+2069). Anchored on ". " so "shifts" does not match "how members get shifts".
 */
const stepLink = (name: string): RegExp => new RegExp(`\\.\\s\\u2068?${name}\\u2069?\\s`);

test('an admin builds a weekly period, publishes it after the check passes, and sets an override @smoke', async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  test.slow();
  const { adminPage, orgUrl } = await createOrg(page, browser, baseURL, testInfo);
  const settings = `${orgUrl}/admin/settings`;

  // A post and a shift type, so a new period has shifts to generate.
  await adminPage.goto(`${settings}?section=posts`);
  await adminPage.getByRole('button', { name: he.settings.posts.add }).click();
  let sheet = adminPage.getByRole('dialog', { name: he.settings.posts.new });
  await sheet.getByLabel(he.settings.catalogue.name).fill('Gate');
  await sheet.getByRole('button', { name: he.action.save }).click();
  await expect(sheet).toBeHidden();
  await adminPage.goto(`${settings}?section=shiftTypes`);
  await adminPage.getByRole('button', { name: he.settings.shiftTypes.add }).click();
  sheet = adminPage.getByRole('dialog', { name: he.settings.shiftTypes.new });
  // The sheet suggests a night, 22:00–06:00 every day; only the name is changed.
  await sheet.getByLabel(he.settings.catalogue.name).fill('Night');
  await sheet.getByRole('button', { name: he.recurring.save }).click();
  // A table on a desktop, a list on a phone: either way its edit button names it.
  await expect(adminPage.getByRole('button', { name: /Night/ })).toBeVisible();

  // No periods yet; the admin creates a weekly one from the sheet.
  await openAdmin(adminPage, testInfo, he.nav.periods);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.periods })).toBeVisible();
  await expect(adminPage.getByText(he.periods.empty.title)).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.periods, '03-no-periods');
  await adminPage.getByRole('button', { name: he.periods.new }).first().click();
  sheet = adminPage.getByRole('dialog', { name: he.periods.new });
  await expect(sheet).toHaveCSS('opacity', '1');
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.periods, '02-new-period');
  await sheet.getByRole('button', { name: he.periods.create.save }).click();

  // The editor opens on the new draft: four steps, with what is still missing.
  await expect(adminPage.getByRole('heading', { level: 1, name: he.periods.editor })).toBeVisible();
  await expect(adminPage.getByText(he.periods.status.draft).first()).toBeVisible();
  await expect(adminPage.getByRole('tab')).toHaveCount(0);
  await expect(adminPage.getByText(he.periods.steps.stagesTodo)).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.period, '00-steps');
  const back = adminPage.getByRole('link', { name: he.periods.steps.back });

  // Step 2: the plain choice, "members choose" by default, saved as one stage.
  await adminPage.getByRole('link', { name: stepLink(he.periods.tab.stages) }).click();
  await expect(
    adminPage.getByRole('heading', { level: 1, name: he.periods.tab.stages }),
  ).toBeVisible();
  await expect(
    adminPage.getByRole('radio', { name: new RegExp(he.periods.method.open) }),
  ).toBeChecked();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.period, '01-stage-choice');
  await adminPage.getByRole('button', { name: he.periods.choice.save, exact: true }).click();
  await expect(
    adminPage.getByRole('button', { name: startsWith(he.periods.stage.editNamed) }),
  ).toHaveCount(1);
  // The toast comes once the screen shows the change: wait for it before waiting it out.
  await expect(adminPage.getByText(he.state.saved)).toBeVisible();
  await expect(adminPage.getByText(he.state.saved)).toBeHidden({ timeout: TOAST_GONE_MS });
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.period, '01-stages');
  await back.click();
  await expect(adminPage.getByText(he.periods.steps.stagesTodo)).toHaveCount(0);

  await adminPage.getByRole('link', { name: stepLink(he.periods.tab.rules) }).click();
  await expect(adminPage.getByRole('heading', { name: he.periods.rules.restTitle })).toBeVisible();
  // Each card says what it counts, and a line puts its numbers into words.
  await expect(adminPage.getByText(he.periods.rules.totalHint)).toBeVisible();
  await expect(adminPage.getByText(startsWith(he.periods.rules.totalExact))).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.period, '02-rules');
  // The suggested rules ask for evening or night shifts, which this org has none of: the quota goes.
  const removeQuota = adminPage.getByRole('button', {
    name: startsWith(he.periods.rules.removeQuota),
  });
  while ((await removeQuota.count()) > 0) await removeQuota.first().click();
  await adminPage.getByRole('button', { name: he.periods.rules.save }).click();
  await expect(adminPage.getByText(he.state.saved)).toBeVisible();
  await expect(adminPage.getByText(he.state.saved)).toBeHidden({ timeout: TOAST_GONE_MS });

  await back.click();
  await adminPage.getByRole('link', { name: stepLink(he.periods.tab.shifts) }).click();
  // A week of the one daily shift type, generated when the draft was created.
  await expect(
    adminPage.getByRole('button', { name: startsWith(he.periods.shifts.editNamed) }),
  ).toHaveCount(7);
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.period, '03-shifts');

  // The self-cancel cutoff is not set yet: the check fails and publishing stays closed.
  const publish = adminPage.getByRole('button', { name: he.periods.header.publish });
  await back.click();
  await adminPage.getByRole('link', { name: stepLink(he.periods.tab.feasibility) }).click();
  await expect(
    adminPage.getByRole('link', { name: he.periods.feasibility.toSettings }),
  ).toBeVisible();
  await expect(publish).toBeDisabled();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.period, '04-feasibility');

  const editorUrl = adminPage.url();
  await adminPage.getByRole('link', { name: he.periods.feasibility.toSettings }).click();
  await adminPage.getByLabel(he.settings.swaps.selfCancel).fill('12');
  await adminPage.getByRole('button', { name: he.action.save }).click();
  await expect(adminPage.getByText(he.state.saved)).toBeVisible();
  await adminPage.goto(editorUrl);
  // Only a warning is left (shifts that may stay empty), which does not block publishing.
  await expect(publish).toBeEnabled();
  await publish.click();
  await expect(publish).toHaveCount(0);
  await back.click();
  // A published period's settings are folded under its live status until asked for.
  await expect(adminPage.getByText(he.periods.status.scheduled)).toHaveCount(0);
  const showSettings = adminPage.getByRole('button', { name: he.periods.settings.show });
  await showSettings.click();
  await expect(
    adminPage.getByRole('button', { name: he.periods.settings.hide, expanded: true }),
  ).toBeVisible();
  await expect(adminPage.getByText(he.periods.status.scheduled).first()).toBeVisible();

  // The list shows the published period with its places.
  await openAdmin(adminPage, testInfo, he.nav.periods);
  await expect(adminPage.getByRole('heading', { level: 1, name: he.nav.periods })).toBeVisible();
  await expect(adminPage.getByText(he.periods.status.scheduled)).toBeVisible();
  await expectNoViolations(adminPage);
  await shot(adminPage, testInfo, SCREEN.periods, '01-list');

  // A member with no login gets a higher total for this period only.
  await adminPage.goto(`${orgUrl}/admin/members`);
  await adminPage.getByRole('button', { name: he.members.add.open }).click();
  sheet = adminPage.getByRole('dialog', { name: he.members.add.title });
  await sheet.getByLabel(he.members.field.name).fill('Guard Two');
  await sheet.getByRole('button', { name: he.members.add.save }).click();
  await adminPage.getByRole('link', { name: /Guard Two/ }).click();
  await expect(adminPage.getByRole('heading', { name: he.members.override.title })).toBeVisible();
  await adminPage.getByLabel(he.periods.rules.max).first().fill('9');
  await adminPage.getByRole('button', { name: he.members.override.save }).click();
  await expect(adminPage.getByText(he.state.saved)).toBeVisible();
  await expect(adminPage.getByRole('button', { name: he.members.override.remove })).toBeVisible();
  await expectNoViolations(adminPage);

  await adminPage.context().close();
});
