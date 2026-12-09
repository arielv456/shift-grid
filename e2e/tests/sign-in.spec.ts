import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { signInWithEmulator } from './sign-in-helper.ts';

test.describe('sign-in screen', () => {
  test('renders right-to-left in Hebrew with a Google sign-in button @smoke', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'he');
    await expect(page.getByRole('button', { name: he.auth.signInWithGoogle })).toBeVisible();
  });

  test('signs in with Google by redirect and signs out (Auth emulator)', async ({ page }) => {
    test.slow(); // the first run also starts the emulator and Vite cold
    await signInWithEmulator(page);
    await page.getByRole('button', { name: he.auth.signOutOfAccount }).click();
    await expect(page.getByRole('button', { name: he.auth.signInWithGoogle })).toBeVisible();
  });

  test('has no axe-core accessibility violations', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: he.auth.signInWithGoogle })).toBeVisible();
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
