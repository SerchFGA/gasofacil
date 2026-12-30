// Lo que responde al toque (rediseño del 2026-12-28): buscador, combustible sin recargar, filtro,
// tanque, orden y gráfica. Todo sobre datos que ya están en la página o en /lugares.json, y con la
// página completa si no hay JavaScript.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const MUNICIPIO = '/gasolineras/baja-california/tijuana/';
const ESTADO = '/gasolineras/baja-california/';
const FICHA = `${MUNICIPIO}av-juarez-107-pl-9001-exp-es-2016/`;

test('el buscador sugiere sin acentos, se maneja con teclado y abre el municipio', async ({
  page,
}) => {
  await page.goto('/');
  const campo = page.getByRole('combobox', { name: 'Busca tu municipio o estado' });
  await campo.fill('tij');
  const opciones = page.getByRole('option');
  await expect(opciones).toHaveCount(1);
  await expect(opciones.first()).toContainText('Tijuana');
  await expect(opciones.first()).toHaveAccessibleName('Tijuana Baja California');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await campo.press('ArrowDown');
  await expect(opciones.first()).toHaveAttribute('aria-selected', 'true');
  await campo.press('Enter');
  await expect(page).toHaveURL(MUNICIPIO);
});

test('el buscador dice qué hacer si nada coincide, y lo escrito no sale del teléfono', async ({
  page,
}) => {
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(r.url()));
  await page.goto(MUNICIPIO);
  await page.getByRole('combobox').fill('qqqq');
  await expect(page.getByText(/Ningún lugar empieza así/)).toBeVisible();
  expect(pedidos.filter((u) => u.includes('qqqq'))).toEqual([]);
  expect(pedidos.filter((u) => u.includes('lugares.json'))).toHaveLength(1);
});

test('los lugares no aceptan parámetros y solo traen nombres públicos', async ({ request }) => {
  const r = await request.get('/lugares.json');
  expect(r.headers()['x-robots-tag']).toBe('noindex');
  const d = await r.json();
  expect(d.estados).toContainEqual(['02', 'Baja California', 'baja-california']);
  expect(d.municipios).toContainEqual(['02', 'Tijuana', 'tijuana', 10]);
  const q = await request.get('/lugares.json?x=1', { maxRedirects: 0 });
  expect(q.status()).toBe(301);
});

test('cambiar de combustible no recarga la página, y atrás regresa al anterior', async ({
  page,
}) => {
  await page.goto(MUNICIPIO);
  await page.evaluate(() => ((window as unknown as { marca: number }).marca = 1));
  await page.getByRole('link', { name: 'Diésel' }).click();
  await expect(page).toHaveURL(`${MUNICIPIO}?producto=diesel`);
  await expect(page.locator('.resumen > div').first()).toContainText('El diésel más barato');
  await expect(page.getByRole('link', { name: 'Diésel' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Diésel' })).toHaveAttribute('aria-current', 'true');
  await page.goBack();
  await expect(page.locator('.resumen > div').first()).toContainText('La regular más barata');
  expect(await page.evaluate(() => (window as unknown as { marca?: number }).marca)).toBe(1);
});

test('una lista larga empieza plegada, se filtra por calle o colonia y se abre completa', async ({
  page,
}) => {
  await page.goto('/gasolineras/queretaro/queretaro/');
  const visibles = page.locator('ol.lista li:visible');
  await expect(visibles).toHaveCount(20);
  await expect(page.locator('.resumen')).toContainText('Otras 23 tienen el mismo precio.');
  const filtro = page.getByRole('searchbox', { name: 'Busca una estación por calle o colonia' });
  await filtro.fill('corregidora alamo');
  await expect(visibles).toHaveCount(1);
  await expect(page.getByText('1 resultado')).toBeVisible();
  // El filtro sigue puesto al cambiar el orden sin recargar.
  await page.getByRole('link', { name: 'Por nombre' }).click();
  await expect(page).toHaveURL(/orden=nombre/);
  await expect(filtro).toHaveValue('corregidora alamo');
  await expect(visibles).toHaveCount(1);
  await filtro.fill('zzz');
  await expect(page.getByText('Nada coincide. Prueba con menos letras.')).toBeVisible();
  await filtro.fill('');
  await expect(visibles).toHaveCount(20);
  await page.getByRole('button', { name: 'Ver las 24 estaciones' }).click();
  await expect(visibles).toHaveCount(24);
  await expect(visibles.nth(20).locator('a')).toBeFocused();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('el tanque recalcula con los litros elegidos y los recuerda en otra página', async ({
  page,
}) => {
  await page.goto(FICHA);
  const tanque = page.locator('[data-tanque]');
  // 40 L a $23.09.
  await expect(tanque).toContainText('$923.60');
  await page.getByRole('slider', { name: 'Ajusta a tu tanque' }).fill('60');
  await expect(tanque).toContainText('$1,385.40');
  await page.goto(MUNICIPIO);
  await expect(tanque).toContainText('por 60 litros');
  await page.getByRole('link', { name: 'Premium' }).click();
  await expect(page).toHaveURL(/premium/);
  await expect(tanque).toContainText('por 60 litros');
});

test('el tanque y la gráfica responden aunque la página abra en un combustible que no los trae', async ({
  page,
}) => {
  // Querétaro no tiene premium: ni tanque ni gráfica hasta cambiar a regular sin recargar.
  await page.goto('/gasolineras/queretaro/queretaro/?producto=premium');
  const tanque = page.locator('[data-tanque]');
  await expect(tanque).toHaveCount(0);
  await expect(page.locator('[data-serie]')).toHaveCount(0);
  await page.getByRole('link', { name: 'Regular' }).click();
  await page.getByRole('slider', { name: 'Ajusta a tu tanque' }).fill('60');
  await expect(tanque).toContainText('$1,434.00');
  const svg = page.locator('[data-serie] svg');
  await svg.scrollIntoViewIfNeeded();
  const c = (await svg.boundingBox())!;
  await page.mouse.move(c.x + 8, c.y + c.height / 2);
  await expect(page.locator('.tendencia .punto')).toHaveText('22 dic: $23.90');
});

test('la lista abierta sigue abierta al cambiar el orden', async ({ page }) => {
  await page.goto('/gasolineras/queretaro/queretaro/');
  await page.getByRole('button', { name: 'Ver las 24 estaciones' }).click();
  await page.getByRole('link', { name: 'Por nombre' }).click();
  await expect(page).toHaveURL(/orden=nombre/);
  await expect(page.locator('ol.lista li:visible')).toHaveCount(24);
});

test('la cuenta del tanque lleva el aviso del precio del que sale (RN-02)', async ({ page }) => {
  await page.goto('/gasolineras/baja-california/tecate/');
  await expect(page.locator('[data-tanque]')).toContainText('⚠ Cambio brusco');
});

test('la cuenta del tanque dice de qué fecha es el precio (RN-01)', async ({ page }) => {
  for (const ruta of [FICHA, MUNICIPIO]) {
    await page.goto(ruta);
    await expect(page.locator('[data-tanque]')).toContainText(
      'Con el dato del 23 de diciembre de 2026',
    );
  }
});

test('el inicio cambia de combustible y ordena los estados por precio', async ({ page }) => {
  await page.goto('/');
  const bc = page.locator('[data-lista-estados] li').filter({ hasText: 'Baja California' });
  await expect(bc.locator('.precio:visible')).toHaveText('$23.92');
  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect(bc.locator('.precio:visible')).toHaveText('$26.25');
  await page.getByRole('button', { name: 'Por precio' }).click();
  await expect(page.getByRole('button', { name: 'Por precio' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('el estado ordena sus municipios por precio', async ({ page }) => {
  await page.goto(ESTADO);
  const primero = page.locator('.municipios li').first();
  await expect(primero).toContainText('Tecate');
  await page.getByRole('button', { name: 'Por precio' }).click();
  await expect(primero).toContainText('Tijuana');
});

test('la gráfica dice el precio del día que se toca', async ({ page }) => {
  await page.goto(MUNICIPIO);
  const svg = page.getByRole('img', { name: /Promedio de la regular en Tijuana/ });
  await svg.scrollIntoViewIfNeeded();
  const c = (await svg.boundingBox())!;
  await page.mouse.move(c.x + 8, c.y + c.height / 2);
  await expect(page.locator('.tendencia .punto')).toHaveText(/^9 dic: \$\d+\.\d{2}$/);
});

test('sin JavaScript están las listas y los enlaces, y no los controles que no servirían', async ({
  browser,
}) => {
  const contexto = await browser.newContext({
    javaScriptEnabled: false,
    baseURL: 'http://localhost:4321',
  });
  const page = await contexto.newPage();
  await page.goto('/');
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('button', { disabled: false })).toHaveCount(0);
  await page.getByRole('link', { name: 'Baja California' }).click();
  await expect(page).toHaveURL(ESTADO);
  await page.goto(MUNICIPIO);
  await expect(page.getByRole('slider')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveCount(0);
  await page.getByRole('link', { name: 'Diésel' }).click();
  await expect(page).toHaveURL(`${MUNICIPIO}?producto=diesel`);
  await expect(page.locator('ol.lista li').first()).toContainText('$25.86');
  await page.goto('/gasolineras/queretaro/queretaro/');
  await expect(page.locator('ol.lista li:visible')).toHaveCount(24);
  await contexto.close();
});

test('la lista plegada se abre completa aunque no carguen los archivos de la página', async ({
  page,
}) => {
  await page.route('**/_astro/*.js', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('/gasolineras/queretaro/queretaro/');
  const visibles = page.locator('ol.lista li:visible');
  await expect(visibles).toHaveCount(20);
  // Sin sus archivos el filtro no hace nada: no se ofrece.
  await expect(page.locator('#filtro')).toBeHidden();
  await page.getByRole('button', { name: 'Ver las 24 estaciones' }).click();
  await expect(visibles).toHaveCount(24);
  await expect(visibles.nth(20).locator('a')).toBeFocused();
});
