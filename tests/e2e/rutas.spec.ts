// Rutas con página, mapa de la calculadora y aviso de costo aproximado (T-021, RF-020).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const RUTA = '/rutas/ciudad-de-mexico-a-acapulco/';
const sinDesborde = () => document.documentElement.scrollWidth <= window.innerWidth;

test('la página de una ruta: total, casetas, mapa, regreso y aviso', async ({ page }) => {
  const r = await page.goto(RUTA);
  expect(r!.status()).toBe(200);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(`${RUTA}$`));
  await expect(page).toHaveTitle(/^De Ciudad de México a Acapulco: casetas y gasolina/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '¿Cuánto cuesta ir de Ciudad de México a Acapulco?',
  );
  await expect(page.locator('.placa [data-total]')).toHaveText(/^\$1,\d{3}$/);
  await expect(page.locator('.placa [data-aproximado]')).toContainText(
    'Costo aproximado, no exacto',
  );
  await expect(page.getByRole('img', { name: /Mapa del camino/ })).toBeVisible();
  await expect(page.locator('[data-sentido=ida] tbody tr')).toHaveCount(6);
  await expect(page.locator('[data-sentido=ida] tbody')).toContainText('Palo Blanco');
  await expect(page.locator('[data-sentido=ida] tfoot')).toContainText('$1,021');
  await expect(page.locator('[data-sentido=regreso] tfoot')).toContainText('$1,021');
  await expect(page.locator('main')).toContainText('Fuente: Comisión Nacional de Energía (CNE)');
  await expect(page.locator('#aproximado')).toContainText('no puede garantizar el total');
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.map((t) => JSON.parse(t)['@type']).sort()).toEqual(['BreadcrumbList', 'FAQPage']);
  // El menú marca «Viaje».
  await expect(page.locator('.menu [aria-current]')).toHaveText('Viaje');
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(sinDesborde)).toBe(true);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('la ruta al revés y con parámetros manda a la canónica; una que no existe es 404', async ({
  request,
}) => {
  for (const mala of ['/rutas/acapulco-a-ciudad-de-mexico/', `${RUTA}?x=1`]) {
    const r = await request.get(mala, { maxRedirects: 0 });
    expect(r.status(), mala).toBe(301);
    expect(r.headers()['location'], mala).toBe(RUTA);
  }
  expect((await request.get('/rutas/acapulco-a-marte/')).status()).toBe(404);
  const mapa = await (await request.get('/sitemap-estaticas.xml')).text();
  expect(mapa.match(/\/rutas\/[a-z-]+\//g)).toHaveLength(20);
});

test('el índice lleva a cada ruta', async ({ page }) => {
  await page.goto('/rutas/');
  await expect(page.locator('main section ul.tarjeta a')).toHaveCount(20);
  expect(await page.evaluate(sinDesborde)).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('link', { name: 'Guadalajara a Manzanillo' }).click();
  await expect(page).toHaveURL('/rutas/guadalajara-a-manzanillo/');
});

test('de la ruta a la calculadora: llega con las ciudades, la cuenta y el mapa', async ({
  page,
}) => {
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(r.url()));
  await page.goto(RUTA);
  await page.getByRole('link', { name: 'Calcular con mi auto' }).click();
  await expect(page.locator('#origen')).toHaveValue('ciudad-de-mexico');
  await expect(page.locator('#casetas')).toHaveValue('1021');
  await expect(page.getByRole('img', { name: 'Mapa del camino de Ciudad de México a Acapulco' })).toBeVisible(); // prettier-ignore
  await expect(page.locator('[data-ruta-dibujada] .linea')).toHaveAttribute('d', /^M[\d. L]+$/);
  await expect(page.locator('[data-reparto] [data-casetas]')).toHaveText('$1,021.00');
  await expect(page.locator('.placa [data-aproximado]')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // Otra ciudad cambia el dibujo; sin casetas no hay barra.
  const antes = await page.locator('[data-ruta-dibujada] .linea').getAttribute('d');
  await page.locator('#origen').selectOption('merida');
  await page.locator('#destino').selectOption('chetumal');
  await expect(
    page.getByRole('img', { name: 'Mapa del camino de Mérida a Chetumal' }),
  ).toBeVisible();
  expect(await page.locator('[data-ruta-dibujada] .linea').getAttribute('d')).not.toBe(antes);
  await expect(page.locator('[data-caja-reparto]')).toBeHidden();
  // Por mar no hay camino: vuelve el país.
  await page.locator('#destino').selectOption('la-paz');
  await expect(page.getByRole('img', { name: /Elige dos ciudades/ })).toBeVisible();
  await expect(page.locator('[data-ruta-dibujada]')).toBeHidden();
  // Las ciudades no salen del teléfono: se piden los archivos completos.
  expect(pedidos.filter((u) => /merida|chetumal/.test(decodeURIComponent(u)))).toEqual([]);
});

test('sin el archivo del dibujo la cuenta sigue', async ({ page }) => {
  await page.route(/trazos.*\.json/, (r) => r.abort());
  await page.goto('/calculadora/viaje/');
  await page.locator('#origen').selectOption('ciudad-de-mexico');
  await page.locator('#destino').selectOption('puebla');
  await expect(page.locator('#km')).toHaveValue('131');
  await expect(page.locator('[data-ruta-dibujada]')).toBeHidden();
});

test('un # desconocido no toca la calculadora', async ({ page }) => {
  await page.goto('/calculadora/viaje/#marte_puebla');
  await expect(page.locator('#destino')).toHaveValue('');
  await expect(page.locator('#km')).toHaveValue('300');
});

test('la ficha de una gasolinera dice que el tanque es aproximado y por qué', async ({ page }) => {
  await page.goto('/gasolineras/baja-california/tijuana/');
  const aviso = page.locator('[data-tanque] [data-aproximado]');
  await expect(aviso).toContainText('Costo aproximado');
  await aviso.getByRole('link', { name: 'Por qué puede cambiar' }).click();
  await expect(page).toHaveURL('/calculadora/#aproximado');
});

test('el tanque avisa que es aproximado y el mapa sigue al combustible', async ({ page }) => {
  await page.goto('/calculadora/');
  const aviso = page.locator('.placa [data-aproximado]');
  await expect(aviso).toContainText('Costo aproximado, no exacto');
  await page.getByRole('button', { name: 'Premium' }).click();
  await expect(aviso).toBeVisible();
  await expect(page.locator('#estados').locator('..')).toHaveAttribute('data-producto', 'premium');
  await page.getByRole('link', { name: 'Por qué puede cambiar' }).click();
  await expect(page.locator('#aproximado')).toBeInViewport();
});
