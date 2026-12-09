import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { signInWithEmulator } from './sign-in-helper.ts';

test.describe('push test page', () => {
  test('explains that the Web Push key is missing instead of offering a dead button', async ({
    page,
  }) => {
    test.slow(); // signs in through the Auth emulator first
    await signInWithEmulator(page);
    await page.goto('/spike/push');
    await expect(page.getByRole('heading', { name: he.spike.push.title })).toBeVisible();
    // The emulator build has no Web Push key, so the page must say so.
    await expect(page.getByText(he.spike.push.missingKey)).toBeVisible();
    await expect(page.getByRole('button', { name: he.spike.push.enable })).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.getByRole('link', { name: he.spike.push.back }).click();
    await expect(page.getByRole('heading', { name: he.join.noOrgTitle })).toBeVisible();
  });
});
