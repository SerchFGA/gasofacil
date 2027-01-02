// Guías cortas y costo de un viaje (T-019; RF-018, RF-019).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { rutaEntre, type TablaRutas } from '../../src/lib/casetas/rutas';

const sinDesborde = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);

test('del índice a cada guía: responde, con cifra del día, fuentes y sitemap', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/guias/');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await sinDesborde(page);
  const rutas = await page
    .locator('[data-guias] a[href^="/guias/"]')
    .evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
  expect(rutas).toHaveLength(5);
  const xml = await (await request.get('/sitemap-estaticas.xml')).text();
  for (const ruta of rutas) {
    await page.goto(ruta);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://gasofacil.mx${ruta}`,
    );
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
    const faq = (await page.locator('script[type="application/ld+json"]').allTextContents())
      .map((l) => JSON.parse(l))
      .find((l) => l['@type'] === 'FAQPage');
    for (const q of faq.mainEntity)
      await expect(page.getByText(q.name, { exact: true })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'De dónde sale' }).getByRole('link'),
    ).not.toHaveCount(0);
    await expect(page.getByText(/^Fuente: Comisión Nacional de Energía/)).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations, ruta).toEqual([]);
    await sinDesborde(page);
    expect(xml).toContain(`<loc>https://gasofacil.mx${ruta}</loc>`);
  }
  for (const ruta of ['/guias/', ...rutas, '/calculadora/viaje/']) {
    const h = (await request.get(ruta)).headers();
    expect(h['permissions-policy'], ruta).toContain('geolocation=()');
    expect(h['content-security-policy'], ruta).toContain("frame-ancestors 'none'");
    expect(h['x-content-type-options'], ruta).toBe('nosniff');
  }
  await page.goto('/guias/premium-o-regular/');
  await expect(page.locator('[data-cifra]')).toContainText('$68.40');
  await expect(page.getByText('Con precios de la CNE del 23 de diciembre de 2026.')).toBeVisible();
  await page.goto('/guias/vales-de-gasolina/');
  await expect(page.locator('[data-cifra]')).toContainText('$956.00');
  expect((await page.goto('/guias/no-existe/'))!.status()).toBe(404);
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
  expect((await request.get('/guias/premium-o-regular/?a=1', { maxRedirects: 0 })).status()).toBe(
    301,
  );
});

test('el viaje: ejemplo, ida y vuelta, casetas, zona y errores, sin mandar nada', async ({
  page,
}) => {
  await page.goto('/calculadora/');
  await page.getByRole('link', { name: 'Viaje y casetas', exact: true }).click();
  await expect(page).toHaveURL('/calculadora/viaje/');
  const total = page.locator('[data-total]');
  await expect(total).toHaveText('$597.50');
  await expect(page.getByText(/^Ejemplo: 300 km/)).toBeVisible();
  // Los archivos de la propia página terminan de bajar antes de contar: desde aquí, ni una petición.
  await page.waitForLoadState('load');
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(r.url()));
  await page.getByLabel('Kilómetros de ida').fill('120');
  await expect(total).toHaveText('$239.00');
  await page.getByLabel('Ida y vuelta').check();
  await expect(total).toHaveText('$478.00');
  await page.getByLabel(/^Casetas/).fill('350');
  await expect(total).toHaveText('$828.00');
  await expect(page.getByText(/Son \$478\.00 de regular y \$350\.00 de casetas/)).toBeVisible();
  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect(total).toHaveText('$874.80');
  await page.getByLabel('Precio promedio de').selectOption({ label: 'Jalisco' });
  await expect(total).toHaveText('Sin dato');
  await page.getByLabel('Precio promedio de').selectOption({ label: 'Todo México' });
  await page.getByLabel('Km por litro de tu auto').fill('0');
  await expect(total).toHaveText('Falta un dato');
  await expect(page.getByText(/Escribe cuántos kilómetros rinde/)).toBeVisible();
  await expect(page.getByLabel('Km por litro de tu auto')).toHaveAttribute('aria-invalid', 'true');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  await sinDesborde(page);
  expect(pedidos).toEqual([]);
  expect(page.url()).toMatch(/\/calculadora\/viaje\/$/);
});

test('las guías y el viaje se encuentran desde el inicio y entre las calculadoras', async ({
  page,
}) => {
  await page.goto('/');
  const guias = page.getByRole('region', { name: 'Guías para cargar gasolina' });
  await expect(guias.getByRole('link')).toHaveCount(5);
  await expect(guias.getByRole('link', { name: 'Comparar precios por marca' })).toHaveAttribute(
    'href',
    '/marcas/',
  );
  await guias.getByRole('link', { name: 'Ver todas las guías' }).click();
  await expect(page).toHaveURL('/guias/');
  await page.goto('/calculadora/');
  const pestanas = page.getByRole('navigation', { name: 'Calculadoras' });
  await expect(pestanas.locator('[aria-current="page"]')).toHaveText('Llenar el tanque');
  // Arriba de la cuenta: se ve sin deslizar.
  expect((await pestanas.boundingBox())!.y).toBeLessThan(
    (await page.locator('.placa').boundingBox())!.y,
  );
  await page.setViewportSize({ width: 320, height: 720 });
  await sinDesborde(page);
  await pestanas.getByRole('link', { name: 'Viaje y casetas' }).click();
  await expect(page).toHaveURL('/calculadora/viaje/');
  await expect(pestanas.locator('[aria-current="page"]')).toHaveText('Viaje y casetas');
  await sinDesborde(page);
});

test('el viaje entre dos ciudades: llena kilómetros y casetas, y solo pide los archivos completos', async ({
  page,
}) => {
  const t = JSON.parse(readFileSync('src/lib/casetas/rutas.json', 'utf8')) as TablaRutas;
  const ida = rutaEntre(t, 'puebla', 'acapulco')!;
  const regreso = rutaEntre(t, 'acapulco', 'puebla')!;
  const km = page.getByLabel('Kilómetros de ida');
  const casetas = page.getByLabel(/^Casetas/);
  const ruta = page.locator('[data-ruta]');
  await page.goto('/calculadora/viaje/');
  await page.waitForLoadState('load');
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(r.url()));
  await page.getByLabel('Sales de').selectOption({ label: 'Puebla' });
  expect(pedidos).toEqual([]);
  await page.getByLabel('Vas a').selectOption({ label: 'Acapulco' });
  await expect(km).toHaveValue(String(ida.km));
  await expect(casetas).toHaveValue(String(ida.pesos));
  await expect(ruta).toContainText(`Son ${ida.km} km`);
  const gasolina = (k: number) => Math.round((k / 12) * 2390);
  const total = page.locator('[data-total]');
  const pesos = (c: number) =>
    `$${(c / 100).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  await expect(total).toHaveText(pesos(gasolina(ida.km) + ida.pesos * 100));
  await page.getByLabel('Ida y vuelta').check();
  await expect(casetas).toHaveValue(String(ida.pesos + regreso.pesos));
  await expect(total).toHaveText(
    pesos(gasolina(ida.km + regreso.km) + (ida.pesos + regreso.pesos) * 100),
  );
  await expect(ruta).toContainText('De regreso');
  // Lo que la persona corrige no se pisa al quitar la vuelta.
  await casetas.fill('900');
  await page.getByLabel('Ida y vuelta').uncheck();
  await expect(km).toHaveValue(String(ida.km));
  await expect(casetas).toHaveValue('900');
  // Dos archivos completos, una vez cada uno (la tabla y el dibujo): las ciudades no salen del teléfono.
  expect(pedidos.map((u) => new URL(u).pathname.split('.')[0]).sort()).toEqual([
    '/_astro/rutas',
    '/_astro/trazos',
  ]);
  expect(pedidos.join()).not.toMatch(/puebla|acapulco|[?]/);
  await page.getByLabel('Vas a').selectOption({ label: 'La Paz' });
  await expect(ruta).toContainText('transbordador');
  await expect(km).toHaveValue('');
  await expect(total).toHaveText('Falta un dato');
  await page.getByLabel('Vas a').selectOption({ label: 'Puebla' });
  await expect(ruta).toHaveText('Elige dos ciudades distintas.');
  // Al quitar una ciudad no se queda el mensaje de la ruta anterior.
  await page.getByLabel('Vas a').selectOption({ label: 'Acapulco' });
  await expect(ruta).toContainText('km');
  await page.getByLabel('Vas a').selectOption({ index: 0 });
  await expect(ruta).toHaveText('');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 320, height: 720 });
  await sinDesborde(page);
});

test('lo que se escribe mientras baja la tabla no se pisa', async ({ page }) => {
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  await page.route(/rutas.*\.json/, async (r) => {
    await espera;
    await r.continue();
  });
  await page.goto('/calculadora/viaje/');
  await page.getByLabel('Sales de').selectOption({ label: 'Puebla' });
  await page.getByLabel('Vas a').selectOption({ label: 'Acapulco' });
  await page.getByLabel('Kilómetros de ida').fill('410');
  soltar();
  await expect(page.locator('[data-ruta]')).toContainText('km');
  await expect(page.getByLabel('Kilómetros de ida')).toHaveValue('410');
  await expect(page.getByLabel(/^Casetas/)).not.toHaveValue('');
});

test('el viaje sin conexión para la tabla: lo dice y se puede escribir', async ({ page }) => {
  await page.goto('/calculadora/viaje/');
  await page.route(/rutas.*\.json/, (r) => r.abort());
  await page.getByLabel('Sales de').selectOption({ label: 'Puebla' });
  await page.getByLabel('Vas a').selectOption({ label: 'Acapulco' });
  await expect(page.locator('[data-ruta]')).toContainText('No pudimos cargar las rutas');
  await expect(page.getByLabel('Kilómetros de ida')).toHaveValue('300');
  await page.unroute(/rutas.*\.json/);
  await page.getByLabel('Vas a').selectOption({ label: 'Atlixco' });
  await expect(page.locator('[data-ruta]')).toContainText(/^Son \d+ km/);
});

test('las marcas nuevas tienen guía, y Pemex no promete un portal', async ({ page }) => {
  await page.goto('/facturacion/');
  for (const m of ['Costco', 'Pemex', 'Mobil', 'Gemma', 'Oktan', 'Lodemo'])
    await expect(
      page.locator('[data-guias]').getByRole('link', { name: m, exact: true }),
    ).toBeVisible();
  await page.goto('/facturacion/pemex/');
  await expect(page.getByRole('link', { name: 'Ver lo que dice Pemex' })).toBeVisible();
  await expect(page).toHaveTitle('Cómo facturar gasolina Pemex: pasos y requisitos | gasofacil');
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', /portal/);
  await expect(page.getByRole('link', { name: /Ir al portal/ })).toHaveCount(0);
  await page.goto('/');
  await page.getByRole('combobox').fill('costco');
  await expect(page.getByRole('option').first()).toHaveAccessibleName(
    'Facturar en Costco Portal y pasos',
  );
});

test('lo que se escribe antes de que cargue el script también cuenta', async ({ page }) => {
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  let retenidos = 0;
  await page.route('**/_astro/*.js', async (ruta) => {
    retenidos++;
    await espera;
    await ruta.continue();
  });
  await page.goto('/calculadora/viaje/', { waitUntil: 'commit' });
  await page.getByLabel('Kilómetros de ida').fill('120');
  await expect(page.locator('[data-total]')).toHaveText('$597.50');
  // Sin un script retenido, la prueba pasaría sin probar nada.
  await expect.poll(() => retenidos).toBeGreaterThan(0);
  soltar();
  await expect(page.locator('[data-total]')).toHaveText('$239.00');
});
