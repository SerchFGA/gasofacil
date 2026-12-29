// T-011 (RF-008): cuánto cuesta llenar el tanque con el promedio de la zona elegida.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const total = (page: Page) => page.locator('[data-total]');

test('del inicio a la calculadora: responde con el promedio de México, su fuente y su fecha', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('main').getByRole('link', { name: 'Calcular mi tanque' }).click();
  await expect(page).toHaveURL('/calculadora/');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gasofacil.mx/calculadora/',
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
  await expect(page).toHaveTitle('¿Cuánto cuesta llenar el tanque? Calculadora | gasofacil');
  const lds = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(lds.map((l) => JSON.parse(l)['@type'])).toEqual(['WebApplication', 'BreadcrumbList']);
  await expect(total(page)).toHaveText('$956.00');
  await expect(page.getByText(/^Fuente: Comisión Nacional de Energía/)).toContainText(
    'Dato del 23 de diciembre de 2026',
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
});

test('zona, combustible y litros cambian la cuenta, y nada sale del teléfono', async ({ page }) => {
  await page.goto('/calculadora/');
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(r.url()));
  await page.getByLabel('Zona').selectOption({ label: 'Baja California' });
  await expect(total(page)).toHaveText('$956.80');
  await expect(page.getByRole('link', { name: /más barata en Baja California/ })).toHaveAttribute(
    'href',
    '/gasolineras/baja-california/',
  );
  await page.getByLabel('Zona').selectOption({ label: 'Todo México' });
  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect(total(page)).toHaveText('$1,049.60');
  await expect(page.locator('caption')).toHaveText(
    '40 litros de diésel, al promedio de cada estado.',
  );
  await page.getByRole('button', { name: 'Regular' }).click();
  await page.getByLabel('Litros', { exact: true }).fill('52');
  await expect(total(page)).toHaveText('$1,242.80');
  await expect(page.locator('tr', { hasText: 'Baja California' })).toContainText('$1,243.84');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(pedidos).toEqual([]);
  expect(page.url()).toMatch(/\/calculadora\/$/);
});

test('recuerda los litros en el teléfono y corrige los que no caben', async ({ page }) => {
  await page.goto('/calculadora/');
  const litros = page.getByLabel('Litros', { exact: true });
  await litros.fill('55');
  await page.reload();
  await expect(litros).toHaveValue('55');
  await expect(total(page)).toHaveText('$1,314.50');
  await litros.fill('');
  await expect(total(page)).toHaveText('$1,314.50');
  await litros.fill('900');
  await litros.blur();
  await expect(litros).toHaveValue('120');
  await expect(total(page)).toHaveText('$2,868.00');
});

test('los litros exactos llegan iguales al control de la ficha', async ({ page }) => {
  await page.goto('/calculadora/');
  await page.getByLabel('Litros', { exact: true }).fill('52');
  await page.goto('/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/');
  await expect(page.getByRole('slider', { name: 'Ajusta a tu tanque' })).toHaveValue('52');
});

test('una zona sin promedio lo dice en vez de inventar una cuenta', async ({ page }) => {
  await page.goto('/calculadora/');
  await page.getByLabel('Zona').selectOption({ label: 'Jalisco' });
  await expect(total(page)).toHaveText('Sin dato');
});

test('no acepta parámetros y va en el sitemap', async ({ request }) => {
  const r = await request.get('/calculadora/?x=1', { maxRedirects: 0 });
  expect(r.status()).toBe(301);
  expect(await (await request.get('/sitemap-estaticas.xml')).text()).toContain(
    '<loc>https://gasofacil.mx/calculadora/</loc>',
  );
});

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('queda la cuenta de referencia y la tabla por estado', async ({ page }) => {
    await page.goto('/calculadora/');
    await expect(total(page)).toHaveText('$956.00');
    await expect(page.locator('tr', { hasText: 'Baja California' })).toContainText('$956.80');
    await expect(page.getByLabel('Zona')).toBeHidden();
  });
});
