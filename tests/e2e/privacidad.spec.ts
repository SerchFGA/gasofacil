// T-012 (RF-012): aviso de privacidad y ads.txt, lo que AdSense pide antes de revisar el sitio.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import parametros from '../../config/parametros.json' with { type: 'json' };

test('del pie de página al aviso, con responsable, contacto y cookies de anuncios', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Privacidad' }).click();
  await expect(page).toHaveURL('/privacidad/');
  await expect(page).toHaveTitle(/Aviso de privacidad/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gasofacil.mx/privacidad/',
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
  const main = page.getByRole('main');
  await expect(main).toContainText('Sergio Fernando González Aguirre');
  // La ley pide identidad y domicilio del responsable.
  await expect(main).toContainText(
    'con domicilio en 3 Oriente 2409, Col. Azcárate, C.P. 72501, Puebla, Puebla, México',
  );
  await expect(main.locator('a[href="mailto:contacto@gasofacil.mx"]').first()).toBeVisible();
  await expect(main).toContainText(/Google.*cookies/);
  // RF-014: la copia que deja el service worker de /favoritos/.
  await expect(main).toContainText('también guarda una copia de esa página');
  // Estadísticas sin cookies, y dónde no van (RN-06).
  await expect(main).toContainText('Cloudflare Web Analytics');
  await expect(main).toContainText('No va en Cerca de mí ni en Mis gasolineras.');
  // Avisos de precio (RF-011): qué se guarda, cómo se borra y quién lo entrega.
  await expect(main).toContainText('la fecha del último aviso');
  await expect(main).toContainText('apaga los avisos en Mis gasolineras');
  await expect(main).toContainText('Google, Mozilla, Apple o Microsoft');
  // Para qué se usan, para qué no, y lo que queda en el teléfono (planeación 08).
  await expect(main).toContainText('tu navegador guarda ahí la dirección de avisos y sus claves');
  await expect(main).toContainText('contar cuántos navegadores tienen avisos');
  await expect(main).toContainText(`grupos de ${parametros.TOTALES_MIN_PERSONAS} o más`);
  await expect(main).toContainText('registro técnico de cada envío');
  await expect(main).toContainText('No la usamos para anuncios');
  await expect(main).toContainText('No pedimos datos personales sensibles');
  await expect(main.locator('a[href="https://adssettings.google.com/"]')).toBeVisible();
  const lds = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(lds.map((l) => JSON.parse(l)['@type'])).toContain('BreadcrumbList');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
});

test('el pie da crédito a la CNE con su licencia y separa lo de gasofacil (RN-01)', async ({
  page,
}) => {
  await page.goto('/privacidad/');
  const pie = page.getByRole('contentinfo');
  await expect(pie).toContainText(
    'Precios: Comisión Nacional de Energía (CNE), con licencia CC BY 4.0;',
  );
  await expect(pie).toContainText('los promedios y los avisos son de gasofacil');
  const enlace = pie.getByRole('link', { name: 'CC BY 4.0' });
  await expect(enlace).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  // rel="license" licenciaría la página entera, no el dato citado.
  await expect(enlace).toHaveAttribute('rel', 'noopener');
});

test('el aviso lleva las cabeceras del sitio y va en el sitemap', async ({ request }) => {
  const r = await request.get('/privacidad/');
  expect(r.status()).toBe(200);
  expect(r.headers()['permissions-policy']).toContain('geolocation=()');
  expect(r.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  const xml = await (await request.get('/sitemap-estaticas.xml')).text();
  expect(xml).toContain('<loc>https://gasofacil.mx/privacidad/</loc>');
});

test('ads.txt autoriza solo a la cuenta de AdSense del sitio', async ({ request }) => {
  const r = await request.get('/ads.txt');
  expect(r.status()).toBe(200);
  expect(r.headers()['content-type']).toContain('text/plain');
  expect((await r.text()).trim()).toBe(
    'google.com, pub-2123338066498227, DIRECT, f08c47fec0942fa0',
  );
});
