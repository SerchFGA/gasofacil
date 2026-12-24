// T-013 bloque 2: páginas de datos contra la D1 local sembrada con datos inventados
// (tests/fixtures/sitio/semilla.sql, `pnpm sembrar` en el webServer de Playwright).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const FICHA = '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/';
const MUNICIPIO = '/gasolineras/baja-california/tijuana/';
const ESTADO = '/gasolineras/baja-california/';

async function sinViolaciones(page: Page) {
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
}

test('el inicio lista los estados, dice la fecha del dato y pasa axe', async ({ page }) => {
  const r = await page.goto('/');
  expect(r!.headers()['x-robots-tag']).toBe('noindex');
  await expect(page).toHaveTitle(/gasofacil/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-MX');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gasofacil.mx/',
  );
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Baja California' })).toHaveAttribute('href', ESTADO);
  await expect(page.getByText('23 de diciembre de 2026')).toBeVisible();
  await sinViolaciones(page);
});

test('la ficha muestra el precio con su fecha y fuente, y pasa axe', async ({ page }) => {
  const r = await page.goto(FICHA);
  expect(r!.status()).toBe(200);
  expect(r!.headers()['x-robots-tag']).toBe('noindex');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gasolinera Av. Juarez 107');
  await expect(page.locator('.letrero').getByText('$23.09')).toBeVisible();
  await expect(page.getByText(/Dato de la CNE del 23 de diciembre de 2026/)).toBeVisible();
  await expect(page.getByText(/Fuente: Comisión Nacional de Energía/)).toBeVisible();
  await expect(page.getByText(/Fuente: INEGI, DENUE/)).toBeVisible();
  // RN-02: el precio de captura del historial se dice con su valor, no se esconde.
  await expect(page.getByText(/Precio dudoso fuera de la gráfica: \$0\.03/)).toBeVisible();
  // RN-03: nunca la razón social.
  await expect(page.locator('body')).not.toContainText('Combustibles Inventados');
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.join(' ')).toContain('"@type":"GasStation"');
  await sinViolaciones(page);
});

test('un precio FUERA_DE_RANGO se muestra con su aviso', async ({ page }) => {
  await page.goto('/gasolineras/baja-california/tijuana/calle-constitucion-8-pl-9015-exp-es-2016/');
  await expect(page.getByText(/Precio dudoso/).first()).toBeVisible();
});

test('la URL vieja, un query y una estación de baja responden 301; un permiso inexistente 404', async ({
  request,
}) => {
  const sin = { maxRedirects: 0 };
  const vieja = await request.get('/gasolineras/x/y/otro-slug-pl-9001-exp-es-2016/', sin);
  expect(vieja.status()).toBe(301);
  expect(vieja.headers()['location']).toBe(FICHA);
  const query = await request.get(`${FICHA}?utm_source=x`, sin);
  expect(query.status()).toBe(301);
  expect(query.headers()['location']).toBe(FICHA);
  const mun = await request.get(`${MUNICIPIO}?producto=regular&x=1`, sin);
  expect(mun.status()).toBe(301);
  expect(mun.headers()['location']).toBe(MUNICIPIO);
  const baja = await request.get(
    '/gasolineras/baja-california/tijuana/gasolinera-pl-9016-exp-es-2016/',
    sin,
  );
  expect(baja.status()).toBe(301);
  expect(baja.headers()['location']).toBe(MUNICIPIO);
  const nada = await request.get(
    '/gasolineras/baja-california/tijuana/algo-pl-1-exp-es-1999/',
    sin,
  );
  expect(nada.status()).toBe(404);
});

test('el municipio ordena por precio o nombre sin JS y pasa axe', async ({ page }) => {
  await page.goto(MUNICIPIO);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gasolineras en Tijuana');
  const primera = page.locator('ol.lista li').first();
  await expect(primera).toContainText('$23.09');
  await page.getByRole('link', { name: 'Por nombre' }).click();
  await expect(page).toHaveURL(`${MUNICIPIO}?orden=nombre`);
  await page.getByRole('link', { name: 'Diésel' }).click();
  await expect(page).toHaveURL(`${MUNICIPIO}?producto=diesel&orden=nombre`);
  await sinViolaciones(page);
});

test('el estado lista sus municipios y pasa axe', async ({ page }) => {
  await page.goto(ESTADO);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Gasolineras en Baja California',
  );
  await expect(page.getByRole('link', { name: 'Tijuana' }).first()).toHaveAttribute(
    'href',
    MUNICIPIO,
  );
  await expect(page.getByRole('link', { name: 'Tecate' })).toBeVisible();
  await sinViolaciones(page);
});
