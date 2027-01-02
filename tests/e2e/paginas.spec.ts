// T-013 bloque 2: páginas de datos contra la D1 local sembrada con datos inventados
// (tests/fixtures/sitio/semilla.sql, `pnpm sembrar` en el webServer de Playwright).
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const FICHA = '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/';
const MUNICIPIO = '/gasolineras/baja-california/tijuana/';
const ESTADO = '/gasolineras/baja-california/';
const TECATE = '/gasolineras/baja-california/tecate/';

async function sinViolaciones(page: Page) {
  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
}

test('el inicio lista los estados, dice la fecha del dato y pasa axe', async ({ page }) => {
  const r = await page.goto('/');
  expect(r!.headers()['x-robots-tag']).toBeUndefined();
  await expect(page).toHaveTitle(/gasofacil/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-MX');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://gasofacil.mx/',
  );
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Baja California' })).toHaveAttribute('href', ESTADO);
  await expect(page.getByText('Precios de la CNE del 23 de diciembre de 2026')).toBeVisible();
  await sinViolaciones(page);
});

test('el inicio dice el promedio nacional con su fuente y dibuja la tendencia (RF-005, RN-01)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /\$23\.90 en México al 23 de diciembre de 2026/,
  );
  const pais = page.getByRole('region', { name: 'Precio promedio en México' });
  await expect(pais.locator('dt')).toHaveText(['Regular', 'Premium', 'Diésel']);
  await expect(pais.locator('dd')).toHaveText(['$23.90', '$25.61', '$26.24']);
  await expect(page.getByText(/^Fuente: Comisión Nacional de Energía/)).toContainText(
    'Dato del 23 de diciembre de 2026',
  );
  await expect(page.getByRole('img', { name: /Promedio de la regular en México/ })).toBeVisible();
});

test('los accesos del inicio van justo debajo de la placa, con la cuenta del día', async ({
  page,
}) => {
  await page.goto('/');
  const accesos = page.getByRole('navigation', { name: 'Herramientas' });
  await expect(accesos.getByRole('link')).toHaveText([
    'Costo de mi viaje',
    'Calcular mi tanque',
    'Facturar mi carga',
    'Mis gasolineras',
  ]);
  await expect(accesos).toContainText('Gasolina y casetas entre 118 ciudades');
  await expect(accesos).toContainText('40 litros de regular al promedio nacional: $956.00');
  const y = async (l: Locator) => (await l.boundingBox())!.y;
  const placa = (await page.locator('.placa').boundingBox())!;
  const hueco = (await y(accesos)) - (placa.y + placa.height);
  expect(hueco).toBeGreaterThanOrEqual(0);
  expect(hueco).toBeLessThan(40);
  expect(await y(accesos)).toBeLessThan(
    await y(page.getByRole('heading', { name: 'Precio promedio en México' })),
  );
  // Todo el recuadro es el enlace, no solo su texto.
  await accesos
    .locator('li')
    .first()
    .click({ position: { x: 20, y: 20 } });
  await expect(page).toHaveURL('/calculadora/viaje/');
});

test('cada combustible lleva el color de su bomba, el mismo en inicio, municipio y ficha', async ({
  page,
}) => {
  const COLOR = {
    regular: 'rgb(0, 112, 60)',
    premium: 'rgb(196, 18, 47)',
    diesel: 'rgb(26, 28, 32)',
  };
  const fondo = (l: Locator, pseudo?: string) =>
    l.evaluate((n, p) => getComputedStyle(n, p).backgroundColor, pseudo);
  const NOMBRE = { regular: 'Regular', premium: 'Premium', diesel: 'Diésel' };
  for (const c of ['regular', 'premium', 'diesel'] as const) {
    await page.goto('/');
    expect(await fondo(page.locator('.promedios dt', { hasText: NOMBRE[c] }))).toBe(COLOR[c]);
    await page.goto('/gasolineras/baja-california/tijuana/');
    const opcion = page.locator(`.opciones [data-combustible="${c}"]`);
    await expect(opcion).toHaveText(NOMBRE[c]);
    expect(await fondo(opcion, '::before')).toBe(COLOR[c]);
    await page.goto('/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/');
    const rotulo = page.locator(`.letrero [data-combustible="${c}"]`);
    await expect(rotulo).toHaveText(NOMBRE[c]);
    expect(await fondo(rotulo)).toBe(COLOR[c]);
  }
});

test('la barra de combustibles cabe en un celular angosto con cualquiera elegido', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const p of ['', '?producto=premium', '?producto=diesel']) {
    await page.goto(`/gasolineras/baja-california/tijuana/${p}`);
    const sobra = await page
      .locator('.placa .opciones a')
      .evaluateAll((as) => as.map((a) => a.scrollWidth - a.clientWidth));
    expect(Math.max(...sobra)).toBeLessThanOrEqual(0);
    const barra = page.locator('.placa .opciones');
    expect(await barra.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  }
});

test('la tendencia del municipio sigue al combustible elegido, y su tabla trae cada día (RF-005)', async ({
  page,
}) => {
  await page.goto(`${MUNICIPIO}?producto=diesel`);
  const figura = page.getByRole('figure').filter({ hasText: 'Promedio del diésel en Tijuana' });
  await expect(figura).toContainText(
    'Al 23 de diciembre de 2026, bajó $0.31 desde el 9 de diciembre de 2026. Sin dato en 1 día del periodo.',
  );
  // El 16 no tiene agregados: la línea se corta en dos en lugar de inventar el dato.
  expect((await figura.locator('path').getAttribute('d'))!.match(/M/g)).toHaveLength(2);
  await figura.getByText('Ver los datos por día').click();
  await expect(figura.locator('tbody tr')).toHaveCount(14);
  await expect(figura.locator('tbody tr').first()).toContainText('$26.12');
  await sinViolaciones(page);
});

test('la ficha muestra el precio con su fecha y fuente, y pasa axe', async ({ page }) => {
  const r = await page.goto(FICHA);
  expect(r!.status()).toBe(200);
  expect(r!.headers()['x-robots-tag']).toBeUndefined();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index,follow');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Gasolinera Av. Juarez 107');
  await expect(page.locator('.letrero').getByText('$23.09')).toBeVisible();
  await expect(page.getByText(/Dato de la CNE del 23 de diciembre de 2026/)).toBeVisible();
  await expect(page.getByText(/Fuente: Comisión Nacional de Energía/)).toBeVisible();
  // RN-09: fuente, edición y el aviso de que gasofacil asoció y ajustó la dirección.
  await expect(
    page.getByText(
      /Dirección\. Fuente: INEGI, DENUE, edición de mayo de 2026\. gasofacil la asoció a esta estación por cercanía y ajustó su formato/,
    ),
  ).toBeVisible();
  // El historial cuenta desde el tramo válido más viejo, no desde el dudoso del 13.
  await expect(page.locator('figure.historial').filter({ hasText: 'Regular' })).toContainText(
    'desde el 15 de diciembre de 2026',
  );
  await expect(page.locator('figure.historial').filter({ hasText: 'Regular' })).toContainText(
    'Último cambio: 20 de diciembre de 2026.',
  );
  // RN-02: el precio de captura del historial se dice con su valor, no se esconde.
  await expect(page.getByText(/Precio dudoso fuera de la gráfica: \$0\.03/)).toBeVisible();
  // RN-03: nunca la razón social, ni en el cuerpo ni en el JSON-LD ni en las metas.
  expect(await page.content()).not.toContain('Combustibles Inventados');
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.join(' ')).toContain('"@type":"GasStation"');
  await sinViolaciones(page);
});

test('la ficha resume cómo han estado sus precios, y calla si no puede decirlo (RF-004, RN-02)', async ({
  page,
}) => {
  await page.goto(FICHA);
  const frases = page.getByRole('region', { name: 'Cómo han estado sus precios' }).locator('li');
  await expect(frases.nth(0)).toHaveText(
    'En los últimos 8 días con dato, su regular estuvo siempre más barata que el promedio de Tijuana: $0.43 menos, en promedio.',
  );
  await expect(frases.nth(1)).toHaveText(
    'Su regular bajó $0.20 desde el 15 de diciembre de 2026: de $23.29 a $23.09.',
  );
  await expect(frases.nth(2)).toContainText('Su premium cuesta');
  await expect(frases.nth(2)).toContainText('y su diésel, ');
  // Con la regular en $0.01 (dudosa) no se dice nada de ella.
  await page.goto('/gasolineras/baja-california/tijuana/calle-constitucion-8-pl-9015-exp-es-2016/');
  await expect(frases).toHaveCount(1);
  await expect(frases).not.toContainText('regular');
  // Con «Cambio brusco» el precio está en el rango, pero sin su aviso no se afirma nada.
  await page.goto('/gasolineras/baja-california/tijuana/blvd-diaz-ordaz-142-pl-9006-exp-es-2016/');
  await expect(frases).toHaveCount(1);
  await expect(frases).not.toContainText('regular');
});

test('un precio FUERA_DE_RANGO lleva su aviso en el letrero y en la lista, sin semáforo', async ({
  page,
}) => {
  await page.goto('/gasolineras/baja-california/tijuana/calle-constitucion-8-pl-9015-exp-es-2016/');
  const regular = page
    .locator('.letrero .fila')
    .filter({ has: page.locator('dt', { hasText: /^Regular$/ }) });
  await expect(regular).toContainText('Precio dudoso: fuera del rango normal');
  await expect(regular.locator('.semaforo')).toHaveCount(0);
  await page.goto(MUNICIPIO);
  const fila = page.locator('ol.lista li').filter({ hasText: 'Constitucion 8' });
  await expect(fila).toContainText('⚠ Dudoso');
  await expect(fila.locator('.semaforo')).toHaveCount(0);
  // Fuera de orden: va al final aunque sea el número más bajo.
  await expect(page.locator('ol.lista li').last()).toContainText('Constitucion 8');
});

test('cambio brusco, premium menor que regular y arriba del tope llevan su aviso (RF-003)', async ({
  page,
}) => {
  await page.goto('/gasolineras/baja-california/tecate/calle-hidalgo-12-pl-9017-exp-es-2016/');
  // Por el nombre del producto en su <dt>: el texto de un aviso puede nombrar otro producto.
  const fila = (p: string) =>
    page
      .locator('.letrero .fila')
      .filter({ has: page.locator('dt', { hasText: new RegExp(`^${p}$`) }) });
  await expect(fila('Regular')).toContainText('Cambio brusco');
  await expect(fila('Regular')).toContainText('premium sale más barata que la regular');
  await expect(fila('Regular')).toContainText('Arriba del tope');
  // Un cambio brusco no sale del promedio: conserva su semáforo.
  await expect(fila('Regular').locator('.semaforo')).toHaveCount(1);
  await expect(fila('Premium')).toContainText('premium sale más barata que la regular');
  await expect(fila('Diésel')).toContainText('Arriba del tope');
  await expect(fila('Diésel')).not.toContainText('premium');
  await page.goto(TECATE);
  const lista = page.locator('ol.lista li').filter({ hasText: 'Hidalgo 12' });
  await expect(lista).toContainText('⚠ Cambio brusco');
  await expect(lista).toContainText('Arriba del tope');
  await sinViolaciones(page);
});

test('sin ubicación válida la ficha lo dice y no ofrece cómo llegar (RF-003)', async ({ page }) => {
  await page.goto('/gasolineras/baja-california/tecate/calle-ocampo-3-pl-9019-exp-es-2016/');
  await expect(page.getByText(/La CNE no reporta una ubicación válida/)).toBeVisible();
  await expect(page.getByRole('link', { name: /Ir con/ })).toHaveCount(0);
  expect(
    (await page.locator('script[type="application/ld+json"]').allTextContents()).join(' '),
  ).not.toContain('GeoCoordinates');
  await expect(page.getByRole('heading', { name: 'Gasolineras cercanas' })).toHaveCount(0);
  await sinViolaciones(page);
  // Sin calle propia, las cercanas sí muestran calles del DENUE: la fuente va igual (RN-09).
  await page.goto('/gasolineras/baja-california/tecate/gasolinera-pl-9018-exp-es-2016/');
  await expect(
    page.getByText(
      /^Calles\. Fuente: INEGI, DENUE, edición de mayo de 2026\. gasofacil las asoció a cada estación por cercanía/,
    ),
  ).toBeVisible();
});

// La 9013 de la semilla está en un punto de la CNE que src/lib/navegacion/puntos.json corrige.
test('para llegar usa el punto de OpenStreetMap con su crédito, y el de la CNE donde no hay otro (RF-004)', async ({
  page,
}) => {
  const guadalajara = '/gasolineras/jalisco/guadalajara/';
  const credito = page.getByText('Punto para llegar: © colaboradores de OpenStreetMap.');
  const maps = 'https://www.google.com/maps/dir/?api=1&destination=';
  const { puntos } = JSON.parse(readFileSync('src/lib/navegacion/puntos.json', 'utf8'));
  const osm = puntos['20.66962,-103.363'];
  expect(osm).toBeTruthy();
  await page.goto(`${guadalajara}av-vallarta-2000-pl-9013-exp-es-2016/`);
  await expect(page.getByRole('link', { name: 'Ir con Google Maps' })).toHaveAttribute(
    'href',
    `${maps}${osm}`,
  );
  await expect(page.getByRole('link', { name: 'Ir con Waze' })).toHaveAttribute(
    'href',
    `https://waze.com/ul?ll=${osm}&navigate=yes`,
  );
  await expect(credito).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.goto(guadalajara);
  await expect(page.getByRole('link', { name: 'Ir a la más barata' })).toHaveAttribute(
    'href',
    `${maps}${osm}`,
  );
  await expect(credito).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.goto(FICHA);
  await expect(page.getByRole('link', { name: 'Ir con Google Maps' })).toHaveAttribute(
    'href',
    `${maps}32.504,-117.023`,
  );
  await expect(credito).toHaveCount(0);
});

test('una dirección sin calle también lleva su fuente del DENUE (RN-09)', async ({ page }) => {
  await page.goto('/gasolineras/baja-california/tecate/gasolinera-pl-9018-exp-es-2016/');
  await expect(page.getByText('Col. El Pedregal')).toBeVisible();
  await expect(page.getByText(/Dirección\. Fuente: INEGI, DENUE/)).toBeVisible();
  await page.goto(TECATE);
  await expect(
    page.getByText(
      /Calles y colonias\. Fuente: INEGI, DENUE, edición de mayo de 2026\. gasofacil las asoció a cada estación por cercanía y ajustó su formato/,
    ),
  ).toBeVisible();
});

test('cada promedio dice de cuántas gasolineras sale (RF-005)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Precio promedio en México' })).toContainText(
    'Promedio de 47 gasolineras con regular, 14 con premium y 14 con diésel.',
  );
  await page.goto('/gasolineras/baja-california/');
  await expect(page.locator('.placa')).toContainText('de 16 gasolineras con regular');
  await page.goto(MUNICIPIO);
  await expect(page.locator('.placa')).toContainText('de 10 gasolineras con regular');
  await page.goto(FICHA);
  await expect(page.locator('.cuantas')).toHaveText([
    'de 10 gasolineras con regular',
    'de 16 gasolineras con regular',
  ]);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const ruta of ['/', '/gasolineras/baja-california/', MUNICIPIO, FICHA]) {
    await page.goto(ruta);
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(sobra, ruta).toBeLessThanOrEqual(0);
  }
});

test('con una sola estación no hay promedio ni lugar en el municipio: serían la estación misma', async ({
  page,
}) => {
  await page.goto('/gasolineras/jalisco/guadalajara/av-vallarta-2000-pl-9013-exp-es-2016/');
  await expect(page.locator('.letrero').getByText('$23.50')).toBeVisible();
  await expect(page.getByText(/Lugar en Guadalajara/)).toHaveCount(0);
  await expect(page.getByText(/Promedio de la regular en Guadalajara/)).toHaveCount(0);
  await page.goto('/gasolineras/jalisco/guadalajara/');
  await expect(page.getByText(/Promedio en Guadalajara/)).toHaveCount(0);
  await expect(page.getByText(/Promedio de la regular en Guadalajara/)).toHaveCount(0);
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
  // Sin municipio no hay URL canónica: 404 en cualquier ruta, no una página por cada variante.
  for (const r of [
    '/gasolineras/baja-california/tijuana/gasolinera-pl-9014-exp-es-2016/',
    '/gasolineras/a1/b1/x-pl-9014-exp-es-2016/',
  ])
    expect((await request.get(r, sin)).status(), r).toBe(404);
  expect((await request.get('/gasolineras/baja-california/no-existe/', sin)).status()).toBe(404);
  expect((await request.get('/gasolineras/no-existe/', sin)).status()).toBe(404);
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
  await expect(
    page.getByRole('img', { name: /Promedio de la regular en Baja California/ }),
  ).toBeVisible();
  await sinViolaciones(page);
});

test('un mínimo con bandera lleva su aviso en los resúmenes y no va en la descripción (RF-003, RN-02)', async ({
  page,
}) => {
  const descripcion = () => page.locator('meta[name="description"]').getAttribute('content');
  // La más barata de Tecate y la única de Guadalajara traen SALTO_BRUSCO en la semilla.
  await page.goto('/gasolineras/jalisco/');
  await expect(page.locator('.destacado')).toContainText('$23.50 (⚠ Cambio brusco)');
  await expect(page.locator('.municipios li')).toContainText('$23.50 (⚠ Cambio brusco)');
  expect(await descripcion()).not.toContain('$');
  await page.goto(ESTADO);
  await expect(page.locator('.destacado')).not.toContainText('⚠');
  // textContent no junta espacios: sin aviso, el punto va pegado a la cifra.
  expect(await page.locator('.destacado').textContent()).toMatch(/\$23\.09\./);
  await expect(page.locator('.municipios li').filter({ hasText: 'Tecate' })).toContainText(
    '$23.90 (⚠ Cambio brusco)',
  );
  expect(await descripcion()).toContain('$23.09');
  await page.goto(TECATE);
  await expect(page.locator('.resumen > div').first()).toContainText('⚠ Cambio brusco');
  // Va el promedio de sus cinco estaciones, nunca el mínimo en duda (decisión del 2026-12-30).
  expect(await descripcion()).toContain('La regular promedia $24.81.');
  expect(await descripcion()).not.toContain('$23.90');
  await sinViolaciones(page);
  // El ahorro contra una cercana con aviso también lo dice.
  await page.goto(
    '/gasolineras/baja-california/tijuana/av-miguel-hidalgo-170-pl-9010-exp-es-2016/',
  );
  await expect(page.locator('.ahorro')).toContainText('te ahorras $14.40 (⚠ Cambio brusco).');
  expect(await descripcion()).toContain('$23.90');
  // Si la regular propia es dudosa, no va en la descripción ni en el JSON-LD.
  await page.goto('/gasolineras/baja-california/tecate/calle-hidalgo-12-pl-9017-exp-es-2016/');
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.join(' ')).toContain('27.5');
  expect(ld.join(' ')).not.toContain('27.99');
  expect(await descripcion()).not.toContain('$');
  // Un asentamiento que no es colonia se nombra por su tipo.
  await page.goto('/gasolineras/jalisco/guadalajara/');
  await expect(page.locator('ol.lista').getByText('Fraccionamiento Arcos')).toBeVisible();
  await expect(page.getByText('1 estación en Guadalajara, Jalisco')).toBeVisible();
  // Con una sola, su «promedio» sería el precio en duda.
  expect(await descripcion()).not.toContain('$');
});

test('sin calle, con parámetros o inexistente no se indexa (RN-05)', async ({ page }) => {
  const robots = () => page.locator('meta[name="robots"]').getAttribute('content');
  await page.goto('/gasolineras/baja-california/tecate/gasolinera-pl-9012-exp-es-2016/');
  expect(await robots()).toBe('noindex,follow');
  await page.goto(`${MUNICIPIO}?producto=diesel`);
  expect(await robots()).toBe('noindex,follow');
  expect((await page.goto('/no-existe/'))!.status()).toBe(404);
  expect(await robots()).toBe('noindex,follow');
});

test('robots.txt lleva al índice, y lo que anuncian los sitemaps responde 200, es canónico y se indexa (RF-009)', async ({
  request,
}) => {
  const locs = (xml: string) =>
    [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
  expect(await (await request.get('/robots.txt')).text()).toContain(
    'Sitemap: https://gasofacil.mx/sitemap.xml',
  );
  const indice = await request.get('/sitemap.xml');
  expect(indice.headers()['content-type']).toContain('application/xml');
  const partes = locs(await indice.text());
  expect(partes).toContain('/sitemap-estaciones-02.xml');
  const rutas: string[] = [];
  for (const p of partes) {
    const r = await request.get(p);
    expect(r.status(), p).toBe(200);
    rutas.push(...locs(await r.text()));
  }
  expect(new Set(rutas).size).toBe(rutas.length);
  expect(rutas).toEqual(expect.arrayContaining(['/', '/cerca/', ESTADO, MUNICIPIO, FICHA]));
  // Una de cada tres basta para no alargar la prueba; las primeras traen inicio, estado y municipio.
  for (const ruta of rutas.filter((_, i) => i < 6 || i % 3 === 0)) {
    const r = await request.get(ruta, { maxRedirects: 0 });
    expect(r.status(), ruta).toBe(200);
    expect(r.headers()['x-robots-tag'], ruta).toBeUndefined();
    const html = await r.text();
    expect(html, ruta).toContain('content="index,follow"');
    expect(html, ruta).toContain(`<link rel="canonical" href="https://gasofacil.mx${ruta}"`);
  }
  expect((await request.get('/sitemap-estaciones-99.xml')).status()).toBe(404);
  expect((await request.get('/sitemap.xml?a=1', { maxRedirects: 0 })).status()).toBe(301);
});

test('solo «cerca de mí» puede pedir la ubicación (RN-06)', async ({ request }) => {
  const politica = async (r: string) => (await request.get(r)).headers()['permissions-policy'];
  expect(await politica('/cerca/')).toContain('geolocation=(self)');
  for (const r of ['/', FICHA, '/lugares.json'])
    expect(await politica(r), r).toContain('geolocation=()');
  const r301 = await request.get('/cerca/?a=1', { maxRedirects: 0 });
  expect(r301.headers()['x-content-type-options']).toBe('nosniff');
});

test('cada página se ve bien aunque falten sus archivos: los estilos van en el HTML (RNF-01)', async ({
  page,
}) => {
  // Cerca de un minuto tras publicar, un HTML puede pedir archivos que esa versión no tiene.
  await page.route('**/_astro/**', (r) => r.fulfill({ status: 404, body: '' }));
  for (const ruta of ['/', ESTADO, MUNICIPIO, FICHA, '/cerca/', '/calculadora/', '/favoritos/']) {
    await page.goto(ruta);
    await expect(page.locator('.placa').first(), ruta).not.toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );
    await expect(page.locator('link[rel="stylesheet"]'), ruta).toHaveCount(0);
  }
  await page.goto('/facturacion/');
  await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(0);
});

test('la ficha dice por qué falta un combustible con dos precios en la CNE (RN-02)', async ({
  page,
}) => {
  await page.goto(
    '/gasolineras/baja-california/tecate/calle-benito-juarez-45-pl-9011-exp-es-2016/',
  );
  const letrero = page.locator('.letrero');
  await expect(letrero.locator('.fila')).toHaveCount(3);
  await expect(letrero).toContainText('dos precios distintos, $25.20 y $27.00');
  // El precio en duda no sale donde no cabe su aviso.
  for (const ld of await page.locator('script[type="application/ld+json"]').allTextContents())
    expect(ld).not.toMatch(/25\.2|27\.0/);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
});

test('/gasolineras/ lleva a la lista de estados del inicio', async ({ request }) => {
  const r = await request.get('/gasolineras/', { maxRedirects: 0 });
  expect(r.status()).toBe(301);
  expect(r.headers()['location']).toBe('/#estados');
});
