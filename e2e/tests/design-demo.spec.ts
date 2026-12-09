import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import he from '../../web/src/i18n/he.json' with { type: 'json' };
import { navName } from './flow-helpers.ts';

test.describe('design demo page', () => {
  test('shows the base components with no accessibility violations @smoke', async ({ page }) => {
    await page.goto('/design');
    await expect(page.getByRole('heading', { level: 1, name: he.nav.myShifts })).toBeVisible();
    await expect(page.getByRole('navigation', { name: he.nav.label })).toBeVisible();
    await expect(page.getByRole('link', { name: navName('myShifts') })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('button', { name: he.demo.cta })).toBeVisible();
    await expect(page.getByRole('button', { name: he.demo.addToCalendar })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });

  test('opens the sheet as a dialog, keeps focus inside it and closes on Escape', async ({
    page,
  }) => {
    await page.goto('/design');
    await page.getByRole('button', { name: he.demo.openSheet }).click();
    const dialog = page.getByRole('dialog', { name: he.demo.sheetTitle });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: he.demo.sheetTitle })).toBeVisible();
    // Wait for the slide-in to finish: colours are blended while it fades in.
    await expect(dialog).toHaveCSS('opacity', '1');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press('Tab');
    await expect(dialog.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('closes an open sheet on back and leaves the page only on the next back', async ({
    page,
  }) => {
    // A page before the demo, so a back that leaves the demo has somewhere to land.
    await page.goto('/design?start');
    await page.goto('/design');
    await page.getByRole('button', { name: he.demo.openSheet }).click();
    const dialog = page.getByRole('dialog', { name: he.demo.sheetTitle });
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/design$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/design\?start$/);
  });

  test('leaves no extra back step after a sheet is closed by its button', async ({ page }) => {
    await page.goto('/design?start');
    await page.goto('/design');
    await page.getByRole('button', { name: he.demo.openSheet }).click();
    const dialog = page.getByRole('dialog', { name: he.demo.sheetTitle });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: he.demo.sheetClose }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/design$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/design\?start$/);
  });

  test('announces a toast with an undo action', async ({ page }) => {
    await page.goto('/design');
    await page.getByRole('button', { name: he.demo.showToast }).click();
    const toast = page.getByRole('status').filter({ hasText: he.demo.toast });
    await expect(toast).toBeVisible();
    await toast.getByRole('button', { name: he.demo.undo }).click();
    await expect(toast).toBeHidden();
  });

  test('keeps every interactive target at least 44px high', async ({ page }) => {
    await page.goto('/design');
    // The page loads its own chunk on first visit; measure once it is there.
    await expect(page.getByRole('button', { name: he.demo.showToast })).toBeVisible();
    const sizes = await page
      .locator('main button:visible, nav:visible a')
      .evaluateAll((elements) =>
        elements.map((el) => Math.round(el.getBoundingClientRect().height)),
      );
    expect(sizes.length).toBeGreaterThan(5);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);
  });

  test('never hides the focused control under the sticky header or the bottom bar', async ({
    page,
  }) => {
    await page.goto('/design');
    const buttons = await page.locator('main button:visible').count();
    for (let i = 0; i < buttons; i++) {
      await page.keyboard.press('Tab');
      const hidden = await page.evaluate(() => {
        const focused = document.activeElement;
        if (!focused?.closest('main')) return false;
        const box = focused.getBoundingClientRect();
        const covers = [...document.querySelectorAll('main > header, nav')]
          .filter((el) => ['sticky', 'fixed'].includes(getComputedStyle(el).position))
          .map((el) => el.getBoundingClientRect())
          .filter((cover) => cover.height > 0 && cover.height < window.innerHeight / 2);
        return covers.some((cover) => box.top < cover.bottom - 1 && box.bottom > cover.top + 1);
      });
      expect(hidden).toBe(false);
    }
  });
});
