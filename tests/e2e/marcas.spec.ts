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
  await expect(placa).toContainText('$24.70');
  const baratas = page.locator('ol.lista li');
  await expect(baratas).toHaveCount(6);
  // Está en duda y lo dice (RN-02).
  await expect(baratas.first()).toContainText('$23.81');
  await expect(baratas.first().locator('.aviso')).toHaveCount(1);
  await expect(baratas.first()).toContainText('Tijuana, Baja California');
  await expect(page.locator('.estados li').first()).toContainText('$24.88');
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
  await expect(page.locator('.marcas li').first()).toContainText('$24.70');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.locator('.marcas').getByRole('link', { name: 'G500' }).click();
  await expect(page.locator('h1')).toHaveText('Gasolineras G500');
});

test('cada marca trae su logo junto a su nombre y nada se sale', async ({ page }) => {
  await page.goto('/marcas/');
  const filas = page.locator('.marcas li');
  await expect(page.locator('.marcas li > [data-logo]')).toHaveCount(await filas.count());
  await expect(page.locator('main')).toContainText('Los logos son de sus dueños');
  // Cargan de verdad: un archivo que falta deja la imagen sin ancho.
  await page.waitForLoadState('load');
  const rotos = await page
    .locator('[data-logo] img')
    .evaluateAll((es) => es.filter((e) => !(e as HTMLImageElement).naturalWidth).length);
  expect(rotos).toBe(0);
  for (const width of [320, 360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const fuera = await page.locator('main :is(li, a, span, img, p)').evaluateAll(
      (es, w) =>
        es
          .filter((e) => {
            const fila = e.closest('.marcas li')?.getBoundingClientRect().right ?? w;
            return (
              e.getBoundingClientRect().right > Math.min(w, fila) + 0.5 ||
              (e.closest('.quien') && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0)
            );
          })
          .map((e) => e.textContent!.trim().slice(0, 30)),
      width,
    );
    expect(fuera, String(width)).toEqual([]);
  }
  await page.goto('/marcas/g500/');
  await expect(page.locator('.placa [data-logo=g500]')).toBeVisible();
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
  await page
    .getByRole('link', { name: 'Precios de hoy en gasolineras que identificamos como G500' })
    .click();
  await expect(page.locator('h1')).toHaveText('Gasolineras G500');
  const xml = await (await request.get('/sitemap-estaticas.xml')).text();
  expect(xml).toContain('/marcas/</loc>');
  expect(xml).toContain('/marcas/g500/</loc>');
  // Sin precios no se indexa, así que tampoco se anuncia.
  expect(xml).not.toContain('/marcas/shell/');
});
