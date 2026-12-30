// De dónde salen los precios (RF-009, RN-01, RN-02) y la imagen al compartir cualquier página.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import parametros from '../../config/parametros.json' with { type: 'json' };

test('del pie a la página de fuentes, con la fecha del dato y las reglas de cada aviso', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByRole('contentinfo')
    .getByRole('link', { name: 'De dónde salen los precios' })
    .click();
  await expect(page).toHaveURL('/fuentes/');
  await expect(page).toHaveTitle(/De dónde salen los precios/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gasofacil.mx/fuentes/',
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
  const main = page.getByRole('main');
  await expect(main).toContainText('23 de diciembre de 2026');
  await expect(main).toContainText('Comisión Nacional de Energía');
  await expect(main).toContainText(`${parametros.ATIPICO_BAJO_PCT}% o más`);
  await expect(main).toContainText(`${parametros.SEMAFORO_PCT}% o más`);
  await expect(main).toContainText(
    'las cercanas se comparan con el promedio del municipio de esa gasolinera',
  );
  await expect(main).toContainText('Arriba del tope');
  await expect(main).toContainText('INEGI');
  await expect(main).toContainText('OpenStreetMap');
  const lds = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(lds.map((l) => JSON.parse(l)['@type'])).toContain('BreadcrumbList');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
});

test('lleva las cabeceras del sitio, va en el sitemap y un parámetro regresa a la ruta limpia', async ({
  request,
}) => {
  const r = await request.get('/fuentes/');
  expect(r.status()).toBe(200);
  expect(r.headers()['permissions-policy']).toContain('geolocation=()');
  expect(r.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(await (await request.get('/sitemap-estaticas.xml')).text()).toContain(
    '<loc>https://gasofacil.mx/fuentes/</loc>',
  );
  expect((await request.get('/fuentes/?x=1', { maxRedirects: 0 })).status()).toBe(301);
});

test('al compartir sale una imagen de 1200 por 630 que existe', async ({ page, request }) => {
  for (const ruta of ['/', '/facturacion/', '/gasolineras/baja-california/']) {
    await page.goto(ruta);
    const meta = (p: string) => page.locator(`meta[property="${p}"]`);
    await expect(meta('og:image'), ruta).toHaveAttribute(
      'content',
      'https://gasofacil.mx/compartir.png',
    );
    await expect(meta('og:image:alt'), ruta).toHaveAttribute('content', /gasolina/);
    await expect(page.locator('meta[name="twitter:card"]'), ruta).toHaveAttribute(
      'content',
      'summary_large_image',
    );
  }
  const r = await request.get('/compartir.png');
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toContain('image/png');
  const png = await r.body();
  // El ancho y el alto van en el encabezado del PNG. WhatsApp no pinta imágenes pesadas.
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  expect(png.length).toBeLessThan(300_000);
});
