// Páginas por marca (RF-013). La semilla tiene seis estaciones identificadas como G500.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('la marca dice de cuántas sale su promedio, por estado y las más baratas', async ({
  page,
}) => {
  await page.goto('/marcas/g500/');
  await expect(page).toHaveTitle('Gasolineras G500: precios de hoy en México | gasofacil');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/marcas\/g500\/$/);
  const placa = page.locator('.placa');
  await expect(placa).toContainText('6 estaciones que identificamos como G500');
  await expect(placa).toContainText('de 6 gasolineras con regular');
  await expect(placa).toContainText('$23.90');
  // La más barata está en duda: sale con su aviso y sin color (RN-02).
  const baratas = page.locator('ol.lista li');
  await expect(baratas).toHaveCount(6);
  await expect(baratas.first()).toContainText('$19.00');
  await expect(baratas.first().locator('.aviso')).toHaveCount(1);
  await expect(baratas.first().locator('.semaforo')).toHaveCount(0);
  await expect(baratas.first()).toContainText('San Juan del Río, Querétaro');
  await expect(page.locator('.estados li')).toContainText('Igual que el estado');
  await expect(page.locator('main')).toContainText('gasofacil no es parte de G500');
  await expect(page.locator('main')).toContainText('INEGI, DENUE');
  await expect(page.locator('main')).toContainText('Fuente: Comisión Nacional de Energía');
  await expect(page.getByRole('link', { name: 'Cómo facturar en G500' })).toBeVisible();
  const ld = (await page.locator('script[type="application/ld+json"]').allTextContents()).map(
    (t) => JSON.parse(t)['@type'],
  );
  expect(ld).toEqual(expect.arrayContaining(['ItemList', 'BreadcrumbList']));
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('el índice lleva a cada marca y pasa axe', async ({ page }) => {
  await page.goto('/marcas/');
  await expect(page.locator('.marcas li').first()).toContainText('$23.90');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.locator('.marcas').getByRole('link', { name: 'G500' }).click();
  await expect(page.locator('h1')).toHaveText('Gasolineras G500');
});

test('una marca sin precios no se indexa; una que no existe da 404', async ({ page, request }) => {
  await page.goto('/marcas/shell/');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('.placa')).toContainText('no hay precios suficientes');
  expect((await request.get('/marcas/orsan/')).status()).toBe(404);
  const r = await request.get('/marcas/g500/?utm_source=x', { maxRedirects: 0 });
  expect(r.status()).toBe(301);
});

test('la ficha y la guía de facturación llevan a la marca, y va en el sitemap', async ({
  page,
  request,
}) => {
  await page.goto('/marcas/g500/');
  await page.locator('ol.lista a').first().click();
  await expect(page.getByText('La marca la identificó gasofacil')).toBeVisible();
  await expect(page.locator('dl a.marca')).toHaveAttribute('href', '/marcas/g500/');
  await page.goto('/facturacion/g500/');
  await page.getByRole('link', { name: 'Precios de hoy en gasolineras G500' }).click();
  await expect(page.locator('h1')).toHaveText('Gasolineras G500');
  const xml = await (await request.get('/sitemap-estaticas.xml')).text();
  expect(xml).toContain('/marcas/</loc>');
  expect(xml).toContain('/marcas/g500/</loc>');
  // Sin precios no se indexa, así que tampoco se anuncia.
  expect(xml).not.toContain('/marcas/shell/');
});
