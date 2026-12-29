// T-011 (RF-007): el índice de facturación y una guía, en móvil, con axe.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('del inicio al índice y de ahí a la guía de una marca', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('main')
    .getByRole('link', { name: /Facturar/ })
    .click();
  await expect(page).toHaveURL('/facturacion/');
  await expect(page.locator('main [data-guias] a')).not.toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.locator('main [data-guias]').getByRole('link', { name: 'G500' }).click();
  await expect(page).toHaveURL('/facturacion/g500/');
});

test('la guía da el portal, el plazo, las fuentes y la fecha, y pasa axe', async ({ page }) => {
  const r = await page.goto('/facturacion/rendichicas/');
  expect(r!.status()).toBe(200);
  await expect(page).toHaveTitle(/Rendichicas/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gasofacil.mx/facturacion/rendichicas/',
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
  await expect(page.getByRole('link', { name: /Ir al portal/ })).toHaveAttribute(
    'href',
    'https://facturacion.rendilitros.com/',
  );
  await expect(page.getByText('24 horas').first()).toBeVisible();
  await expect(page.getByText(/Verificado el 29 de diciembre de 2026/)).toBeVisible();
  // Cada pregunta del FAQPage está visible en la página.
  const lds = await page.locator('script[type="application/ld+json"]').allTextContents();
  const faq = lds.map((l) => JSON.parse(l)).find((l) => l['@type'] === 'FAQPage');
  for (const q of faq.mainEntity)
    await expect(page.getByText(q.name, { exact: true })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
});

test('si no se pudo ver el plazo, la guía no afirma que la marca no lo publica', async ({
  page,
}) => {
  await page.goto('/facturacion/');
  await expect(page.locator('main [data-guias] li', { hasText: 'Hidrosina' })).toContainText(
    'Plazo sin confirmar',
  );
  await page.goto('/facturacion/hidrosina/');
  await expect(page.getByText('Plazo sin confirmar', { exact: true })).toBeVisible();
  await expect(page.getByText(/no publica/)).toHaveCount(0);
});

test('todas las guías responden, llevan las cabeceras del sitio y van en el sitemap', async ({
  page,
  request,
}) => {
  await page.goto('/facturacion/');
  const rutas = await page
    .locator('main [data-guias] a')
    .evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(rutas.length).toBeGreaterThanOrEqual(8);
  const xml = await (await request.get('/sitemap-estaticas.xml')).text();
  for (const ruta of ['/facturacion/', ...rutas]) {
    const r = await request.get(ruta);
    expect(r.status(), ruta).toBe(200);
    expect(r.headers()['permissions-policy'], ruta).toContain('geolocation=()');
    expect(r.headers()['content-security-policy'], ruta).toContain("frame-ancestors 'none'");
    expect(xml).toContain(`<loc>https://gasofacil.mx${ruta}</loc>`);
  }
  expect((await request.get('/facturacion/no-existe/')).status()).toBe(404);
});
