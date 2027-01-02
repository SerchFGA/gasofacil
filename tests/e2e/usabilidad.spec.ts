// Menú a la vista, buscador que entiende marca, código postal y errores, y compartir (T-018).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const MUNICIPIO = '/gasolineras/baja-california/tijuana/';
const FICHA = `${MUNICIPIO}av-juarez-107-pl-9001-exp-es-2016/`;

test('el menú está en todas las páginas, dice dónde estás y cabe desde 320 px', async ({
  page,
}) => {
  const rutas = ['/', '/calculadora/', '/calculadora/viaje/', '/facturacion/g500/', FICHA];
  for (const [ruta, width] of rutas.flatMap((r) =>
    [320, 353, 360, 377].map((w) => [r, w] as const),
  )) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(ruta);
    const menu = page.getByRole('navigation', { name: 'Principal' });
    await expect(menu.getByRole('link')).toHaveText([
      'Cerca',
      'Viaje',
      'Tanque',
      'Facturar',
      'Guías',
      'Guardadas',
    ]);
    expect(await menu.evaluate((n) => n.scrollWidth - n.clientWidth), ruta).toBeLessThanOrEqual(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  }
  const actual = page.getByRole('navigation', { name: 'Principal' }).locator('[aria-current]');
  await expect(actual).toHaveCount(0);
  await page.goto('/calculadora/');
  await expect(actual).toHaveText('Tanque');
  await expect(actual).toHaveAttribute('aria-current', 'page');
  // El viaje cuelga de la misma ruta: solo se marca uno.
  await page.goto('/calculadora/viaje/');
  await expect(actual).toHaveText('Viaje');
  await expect(actual).toHaveAttribute('aria-current', 'page');
  // «Marcas» sale cuando hay ancho; en el celular está en el pie.
  await page.setViewportSize({ width: 1024, height: 740 });
  await expect(
    page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Marcas' }),
  ).toBeVisible();
  await page.goto('/facturacion/g500/');
  await expect(actual).toHaveText('Facturar');
  await expect(actual).toHaveAttribute('aria-current', 'true');
});

test('el buscador entiende municipio con estado, un error y una marca', async ({ page }) => {
  await page.goto('/');
  const campo = page.getByRole('combobox');
  const primera = page.getByRole('option').first();
  await campo.fill('tijuana baja california');
  await expect(primera).toHaveAccessibleName('Tijuana Baja California');
  await campo.fill('');
  await campo.fill('tijuna');
  await expect(primera).toHaveAccessibleName('Tijuana Baja California');
  await campo.fill('g500');
  await expect(primera).toHaveAccessibleName('G500 Precios por marca');
  await campo.fill('marcas');
  await expect(primera).toHaveAccessibleName('Precios por marca Todas las marcas');
  await campo.fill('g500');
  await expect(primera).toHaveAccessibleName('G500 Precios por marca');
  await campo.press('Enter');
  await expect(page).toHaveURL('/marcas/g500/');
});

test('un código postal lleva a su municipio y no sale del teléfono', async ({ page }) => {
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(r.url()));
  await page.goto('/');
  const campo = page.getByRole('combobox');
  await campo.fill('tij');
  await expect(page.getByRole('option')).toHaveCount(1);
  expect(pedidos.filter((u) => u.includes('codigos.json'))).toEqual([]);
  await campo.fill('22000');
  await expect(page.getByRole('option').first()).toContainText('C.P. 22000');
  await campo.fill('99999');
  await expect(page.getByText(/No conocemos gasolineras con ese código postal/)).toBeVisible();
  expect(pedidos.filter((u) => /22000|99999/.test(u))).toEqual([]);
  expect(pedidos.filter((u) => u.includes('codigos.json'))).toHaveLength(1);
});

test('los códigos van con noindex y sin parámetros', async ({ request }) => {
  const r = await request.get('/codigos.json');
  expect(r.headers()['x-robots-tag']).toBe('noindex');
  expect(await r.json()).toContainEqual([
    '02',
    'tijuana',
    expect.stringMatching(/^\d{5}( \d{5})*$/),
  ]);
  expect((await request.get('/codigos.json?x=1', { maxRedirects: 0 })).status()).toBe(301);
});

test('compartir abre el menú del teléfono con el precio y su fecha', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.share = (d) => {
      (window as unknown as { compartido: unknown }).compartido = d;
      return Promise.resolve();
    };
  });
  await page.goto(FICHA);
  await page.getByRole('link', { name: 'Compartir', exact: true }).click();
  expect(
    await page.evaluate(() => (window as unknown as { compartido: unknown }).compartido),
  ).toEqual({
    text: expect.stringMatching(/^Regular a \$23\.09 en .*Tijuana \(23 de diciembre de 2026\)\.$/),
    url: `https://gasofacil.mx${FICHA}`,
  });
  await expect(page).toHaveURL(FICHA);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('un precio con duda se comparte sin la cifra (RN-02)', async ({ page }) => {
  // La más barata de San Juan del Río está muy por debajo de lo normal.
  await page.goto('/gasolineras/queretaro/san-juan-del-rio/');
  await expect(page.locator('[data-compartir]')).toHaveAttribute(
    'data-compartir',
    'Precios de gasolina en San Juan del Río.',
  );
  await page.goto('/gasolineras/queretaro/san-juan-del-rio/gasolinera-pl-9201-exp-es-2016/');
  await expect(page.locator('.letrero')).toContainText('$19.00');
  await expect(page.locator('[data-compartir]')).toHaveAttribute(
    'data-compartir',
    'Precios de Gasolinera PL/9201, San Juan del Río.',
  );
});

test.describe('sin JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('compartir es un enlace a WhatsApp y el menú funciona', async ({ page }) => {
    await page.goto(FICHA);
    await expect(page.getByRole('link', { name: 'Compartir por WhatsApp' })).toHaveAttribute(
      'href',
      /^https:\/\/wa\.me\/\?text=Regular%20a%20%2423\.09/,
    );
    await page
      .getByRole('navigation', { name: 'Principal' })
      .getByRole('link', { name: 'Viaje' })
      .click();
    await expect(page).toHaveURL('/calculadora/viaje/');
  });
});
