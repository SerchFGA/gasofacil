import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('el inicio provisional tiene SEO básico y pasa axe', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/gasofacil/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-MX');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gasofacil.mx/',
  );
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});
