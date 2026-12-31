// El precio en 2027 (T-017, RF-016): impuesto con su acuerdo, tope de los parámetros y promedio.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const RUTA = '/precio-gasolina-2027/';

test('del inicio a la página de 2027, con el promedio y el cambio del impuesto', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Qué cambia en 2027/ }).click();
  await expect(page).toHaveURL(RUTA);
  await expect(page).toHaveTitle(/Precio de la gasolina en 2027/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `https://gasofacil.mx${RUTA}`,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
  const placa = page.locator('.placa');
  await expect(placa).toContainText('$23.90');
  await expect(placa).toContainText('23 de diciembre de 2026');
  // Contra la última semana de 2026, que ya no cambia.
  await expect(page.locator('[data-impuesto] tr', { hasText: 'Diésel' })).toContainText('$3.89');
  await expect(page.getByRole('main')).toContainText('$24.00 la regular y $27.00 el diésel');
  await expect(page.getByText(/^Fuente: Comisión Nacional de Energía/)).toBeVisible();
  // La semilla es de 2026: todavía no hay un cambio del año que contar.
  await expect(page.getByRole('heading', { name: 'Cuánto ha cambiado en el año' })).toHaveCount(0);
  const lds = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(
    (l) => JSON.parse(l),
  );
  expect(lds.map((l) => l['@type'])).toEqual(
    expect.arrayContaining(['Article', 'FAQPage', 'BreadcrumbList']),
  );
  // Solo preguntas que se ven en la página.
  for (const q of lds.find((l) => l['@type'] === 'FAQPage').mainEntity)
    await expect(page.getByRole('heading', { name: q.name })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  for (const width of [320, 412]) {
    await page.setViewportSize({ width, height: 800 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  }
});

test('va en el sitemap y un parámetro regresa a la ruta limpia', async ({ request }) => {
  expect(await (await request.get('/sitemap-estaticas.xml')).text()).toContain(
    `<loc>https://gasofacil.mx${RUTA}</loc>`,
  );
  expect((await request.get(`${RUTA}?x=1`, { maxRedirects: 0 })).status()).toBe(301);
});
