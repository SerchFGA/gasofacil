// T-013 bloque 3 (RF-006, RN-06): «cerca de mí» con ubicación simulada contra la semilla.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test';

const QUERETARO = { latitude: 20.6123, longitude: -100.4123 };
const BOTON = 'Usar mi ubicación';
const ubicar = async (contexto: BrowserContext, geolocation: typeof QUERETARO) => {
  await contexto.grantPermissions(['geolocation']);
  await contexto.setGeolocation(geolocation);
};
const filas = (page: Page) => page.locator('[data-cerca] ol li');

test('del inicio a la lista: las más cercanas con precio, distancia y fecha', async ({
  page,
  context,
}) => {
  await ubicar(context, QUERETARO);
  await page.goto('/');
  await page.getByRole('link', { name: 'Gasolineras cerca de mí' }).click();
  await expect(page).toHaveURL('/cerca/');
  await expect(filas(page)).toHaveCount(0);
  await page.getByRole('button', { name: BOTON }).click();
  await expect(filas(page)).toHaveCount(20);
  await expect(filas(page).first()).toContainText('$23.90');
  await expect(filas(page).first()).toContainText(/a \d+(\.\d)? k?m/);
  await expect(page.locator('[data-cerca]')).toContainText('Dato de la CNE del 23 de diciembre');
  await expect(page.locator('[data-cerca]')).toContainText('INEGI, DENUE, edición de mayo de 2026');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await filas(page).first().getByRole('link').click();
  await expect(page).toHaveURL(/\/gasolineras\/queretaro\/queretaro\/.+/);
});

test('en Tijuana, junto a la frontera, ordena por precio y avisa de los dudosos (RN-02)', async ({
  page,
  context,
}) => {
  await ubicar(context, { latitude: 32.53, longitude: -117.02 });
  await page.goto('/cerca/');
  await page.getByRole('button', { name: BOTON }).click();
  await expect(filas(page).first()).toContainText('$23.09');
  await expect(filas(page).last()).toContainText('⚠ Dudoso');
  await expect(filas(page).filter({ hasText: '$23.54' })).toContainText('⚠ Cambio brusco');
});

test('el combustible elegido cambia la lista y se recuerda', async ({ page, context }) => {
  await ubicar(context, { latitude: 32.53, longitude: -117.02 });
  await page.goto('/cerca/');
  await page.getByRole('button', { name: 'Diésel' }).click();
  await page.getByRole('button', { name: BOTON }).click();
  await expect(filas(page).first()).toContainText('$25.86');
  await page.getByRole('button', { name: 'Premium' }).click();
  await expect(filas(page).first()).toContainText('$25.08');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Premium' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('sin gasolineras cerca, y fuera de México, lo dice', async ({ page, context }) => {
  await ubicar(context, { latitude: 25.5, longitude: -101.5 });
  await page.goto('/cerca/');
  await page.getByRole('button', { name: BOTON }).click();
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText('No hay gasolineras');
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(r.url()));
  await context.setGeolocation({ latitude: 40.7, longitude: -74 });
  await page.getByRole('button', { name: BOTON }).click();
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText(
    'solo tiene datos de México',
  );
  expect(pedidos).toEqual([]);
});

test('sin permiso o sin red lo explica y deja el buscador de municipio', async ({
  page,
  context,
}) => {
  await context.clearPermissions();
  await page.goto('/cerca/');
  await page.getByRole('button', { name: BOTON }).click();
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText('No diste permiso');
  await expect(page.getByRole('combobox')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await ubicar(context, QUERETARO);
  await page.route('**/cerca/*.json', (r) => r.abort());
  await page.getByRole('button', { name: BOTON }).click();
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText('Revisa tu conexión');
});

test('la ubicación no sale del teléfono: solo se piden zonas, y nada la guarda (RN-06)', async ({
  browser,
  baseURL,
}) => {
  const recorrido = async (geolocation: typeof QUERETARO) => {
    const contexto = await browser.newContext({
      baseURL,
      geolocation,
      permissions: ['geolocation'],
    });
    const page = await contexto.newPage();
    // Se anota desde antes de abrir la página, y se revisa al final: un `expect` dentro de un
    // manejador de eventos podría no tumbar la prueba.
    const todos: Request[] = [];
    const consola: string[] = [];
    let enchufes = 0;
    contexto.on('request', (r) => todos.push(r));
    page.on('websocket', () => enchufes++);
    page.on('console', (m) => consola.push(m.text()));
    // Cuenta cada vez que la página pide la ubicación, por cualquiera de los dos caminos.
    await page.addInitScript(() => {
      const w = window as unknown as { veces: number };
      w.veces = 0;
      for (const f of ['getCurrentPosition', 'watchPosition'] as const) {
        const original = Geolocation.prototype[f] as (...a: unknown[]) => unknown;
        Geolocation.prototype[f] = function (this: Geolocation, ...a: unknown[]) {
          w.veces++;
          return original.apply(this, a);
        } as never;
      }
    });
    const veces = () => page.evaluate(() => (window as unknown as { veces: number }).veces);
    await page.goto('/cerca/');
    await page.waitForLoadState('networkidle');
    // Con el permiso ya dado, abrir la página no lee la ubicación ni pide zonas.
    expect(await veces()).toBe(0);
    const alAbrir = todos.length;
    expect(todos.filter((r) => r.url().endsWith('.json'))).toEqual([]);
    await page.getByRole('button', { name: BOTON }).click();
    await expect(filas(page)).toHaveCount(20);
    await page.getByRole('button', { name: 'Diésel' }).click();
    await page.getByRole('button', { name: 'Regular' }).click();
    await expect(filas(page)).toHaveCount(20);
    const guardado = await page.evaluate(async () => ({
      local: { ...localStorage },
      sesion: { ...sessionStorage },
      galletas: document.cookie,
      historia: history.state,
      url: location.href,
      bases: (await indexedDB.databases()).length,
      caches: (await caches.keys()).length,
    }));
    expect(guardado).toEqual({
      local: { 'gasofacil:combustible': 'regular' },
      sesion: {},
      galletas: '',
      historia: null,
      url: `${baseURL}/cerca/`,
      bases: 0,
      caches: 0,
    });
    expect(await veces()).toBe(1);
    expect(consola).toEqual([]);
    expect(enchufes).toBe(0);
    for (const [i, r] of todos.entries()) {
      expect(new URL(r.url()).origin).toBe(new URL(baseURL!).origin);
      expect(r.method()).toBe('GET');
      expect(r.postData()).toBeNull();
      const cabeceras = await r.allHeaders();
      // La fuente se precarga antes de leerse la etiqueta `no-referrer`: al cargar puede ir la
      // dirección de la página, sin nada más. Desde el toque, nada.
      const referer = cabeceras['referer'] ?? '';
      if (i < alAbrir) expect(['', `${baseURL}/cerca/`]).toContain(referer);
      else expect(referer).toBe('');
      expect(cabeceras['cookie'] ?? '').toBe('');
      // Ninguna cabecera propia: por ahí también podría salir el punto.
      expect(Object.keys(cabeceras).filter((h) => h.startsWith('x-'))).toEqual([]);
    }
    const pedidos = todos.slice(alAbrir).map((r) => r.url().replace(baseURL!, ''));
    await contexto.close();
    return pedidos;
  };
  const zonas = ['20_-101', '20_-100', '21_-101', '21_-100'].map((z) => `/cerca/${z}.json`);
  // Lista blanca: ni una petición más. Dos puntos del mismo cuadro piden lo mismo, en el mismo orden.
  expect(await recorrido(QUERETARO)).toEqual(zonas);
  expect(await recorrido({ latitude: 20.6987, longitude: -100.3456 })).toEqual(zonas);
});

test('la página no manda de dónde viene quien toca una estación', async ({ page, context }) => {
  await ubicar(context, QUERETARO);
  await page.goto('/cerca/');
  await page.getByRole('button', { name: BOTON }).click();
  const [pedido] = await Promise.all([
    page.waitForRequest(/\/gasolineras\/queretaro\/queretaro\/.+/),
    filas(page).first().getByRole('link').click(),
  ]);
  expect(pedido.headers()['referer'] ?? '').toBe('');
});

test('con red de 4G lenta, del toque a la lista pasan menos de 3 segundos', async ({
  page,
  context,
}) => {
  await ubicar(context, QUERETARO);
  await page.goto('/cerca/');
  const red = await context.newCDPSession(page);
  await red.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
  await page.getByRole('button', { name: BOTON }).click();
  await expect(filas(page)).toHaveCount(20, { timeout: 3000 });
});

test('una zona mal escrita o fuera de México es 404, y un query va a la ruta limpia', async ({
  request,
}) => {
  const r = await request.get('/cerca/20_-101.json');
  expect(r.status()).toBe(200);
  expect(r.headers()['x-robots-tag']).toBe('noindex');
  expect((await r.json()).estaciones).toHaveLength(24);
  for (const z of ['020_-101', '20.5_-101', '34_-118', 'x'])
    expect((await request.get(`/cerca/${z}.json`)).status(), z).toBe(404);
  const limpia = await request.get('/cerca/20_-101.json?a=1', { maxRedirects: 0 });
  expect(limpia.status()).toBe(301);
  expect(limpia.headers()['location']).toBe('/cerca/20_-101.json');
  expect(limpia.headers()['x-robots-tag']).toBe('noindex');
  expect((await request.get('/cerca/?a=1', { maxRedirects: 0 })).status()).toBe(301);
});

test('sin JavaScript no hay botón, y sí el camino por estado', async ({ browser, baseURL }) => {
  const contexto = await browser.newContext({ baseURL, javaScriptEnabled: false });
  const page = await contexto.newPage();
  await page.goto('/cerca/');
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Elige tu estado' })).toBeVisible();
  await contexto.close();
});

test('un precio atípico lleva su aviso y no dice «Barato» en ninguna página (RF-003, RN-02)', async ({
  page,
  context,
}) => {
  const AVISO = '⚠ Muy por debajo de lo normal';
  const sinCifra = async () =>
    expect(await page.locator('meta[name="description"]').getAttribute('content')).not.toContain(
      '19.00',
    );
  await page.goto('/gasolineras/queretaro/');
  await expect(page.locator('.placa')).toContainText(AVISO);
  await expect(page.getByRole('listitem').filter({ hasText: 'San Juan' })).toContainText(AVISO);
  await sinCifra();

  await page.goto('/gasolineras/queretaro/san-juan-del-rio/');
  await expect(page.locator('.placa')).toContainText(AVISO);
  await expect(page.locator('[data-tanque]')).toContainText(AVISO);
  await expect(page.locator('ol.lista li').first()).toContainText('$19.00');
  await expect(page.locator('ol.lista li').first()).toContainText(AVISO);
  await expect(page.getByText('Barato', { exact: true })).toHaveCount(0);
  await sinCifra();

  // Entre las cercanas de su vecina.
  await page.locator('ol.lista li a').nth(1).click();
  await expect(page.locator('ol.lista li').filter({ hasText: '$19.00' })).toContainText(AVISO);
  await expect(page.getByText('Barato', { exact: true })).toHaveCount(0);
  // Y en la suya, que tampoco lo pone en el JSON-LD.
  await page.locator('ol.lista li').filter({ hasText: '$19.00' }).getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('PL/9201');
  await expect(page.locator('.placa')).toContainText(AVISO);
  await expect(page.getByText('Barato', { exact: true })).toHaveCount(0);
  expect(
    (await page.locator('script[type="application/ld+json"]').allTextContents()).join(),
  ).not.toContain('19.00');
  await sinCifra();

  await ubicar(context, { latitude: 20.4, longitude: -99.9 });
  await page.goto('/cerca/');
  await page.getByRole('button', { name: BOTON }).click();
  await expect(filas(page).first()).toContainText('$19.00');
  await expect(filas(page).first()).toContainText(AVISO);
});

test('ni la lista, ni un error, ni cero resultados mueven la pantalla (RNF-02)', async ({
  browser,
  baseURL,
}) => {
  const salto = async (punto: typeof QUERETARO | null, mensaje: string, yLuegoFalla = false) => {
    const contexto = await browser.newContext({
      baseURL,
      viewport: { width: 412, height: 839 },
      permissions: punto ? ['geolocation'] : [],
      ...(punto ? { geolocation: punto } : {}),
    });
    const page = await contexto.newPage();
    // La respuesta llega cuando el toque ya no disculpa el salto (500 ms).
    await page.addInitScript(() => {
      const original = Geolocation.prototype.getCurrentPosition;
      Geolocation.prototype.getCurrentPosition = function (...a) {
        setTimeout(() => original.apply(this, a), 900);
      };
      const w = window as unknown as { salto: number };
      w.salto = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[])
          if (!e.hadRecentInput) w.salto += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto('/cerca/');
    await page.getByRole('button', { name: BOTON }).click();
    await expect(page.locator('[data-cerca] > [role=status]')).toContainText(mensaje);
    if (yLuegoFalla) {
      // Otra búsqueda que falla: la lista se va y el buscador vuelve a su lugar.
      await contexto.setGeolocation(null);
      await page.getByRole('button', { name: BOTON }).click();
      await expect(page.locator('[data-cerca] > [role=status]')).toContainText('No pudimos saber');
      await expect(filas(page).first()).toBeHidden();
    }
    await expect(page.getByRole('combobox')).toBeVisible();
    // Un par de cuadros para que el navegador reporte el último salto.
    await page.waitForTimeout(300);
    const valor = await page.evaluate(() => (window as unknown as { salto: number }).salto);
    await contexto.close();
    return valor;
  };
  expect(await salto(QUERETARO, 'la más barata primero')).toBeLessThan(0.05);
  expect(await salto(QUERETARO, 'la más barata primero', true)).toBeLessThan(0.05);
  expect(await salto({ latitude: 25.5, longitude: -101.5 }, 'No hay')).toBeLessThan(0.05);
  expect(await salto(null, 'No diste permiso')).toBeLessThan(0.05);
});

test('con el aviso de permiso sin contestar sigue el buscador, y se puede volver a tocar', async ({
  page,
  context,
}) => {
  await ubicar(context, QUERETARO);
  // El navegador no contesta la primera vez: hay quien cierra el aviso sin decidir.
  await page.addInitScript(() => {
    const original = Geolocation.prototype.getCurrentPosition;
    let veces = 0;
    Geolocation.prototype.getCurrentPosition = function (...a) {
      // La primera contesta tarde, cuando la segunda ya dio la lista.
      if (++veces > 1) original.apply(this, a);
      else (window as unknown as { tarde: () => void }).tarde = () => a[1]?.({ code: 1 } as never);
    };
  });
  await page.goto('/cerca/');
  const boton = page.getByRole('button', { name: BOTON });
  await boton.click();
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText('Buscando tu ubicación');
  await expect(page.getByRole('combobox')).toBeVisible();
  await expect(boton).not.toHaveAttribute('aria-disabled', 'true');
  await boton.click();
  await expect(filas(page)).toHaveCount(20);
  await page.evaluate(() => (window as unknown as { tarde: () => void }).tarde());
  await page.waitForTimeout(100);
  await expect(filas(page).first()).toBeVisible();
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText('la más barata primero');
});

test('un error no le quita el teclado a quien ya escribe su municipio', async ({
  page,
  context,
}) => {
  await ubicar(context, QUERETARO);
  await page.goto('/cerca/');
  const boton = page.getByRole('button', { name: BOTON });
  await boton.click();
  await expect(filas(page)).toHaveCount(20);
  await page.evaluate(() => {
    Geolocation.prototype.getCurrentPosition = (_bien, mal) =>
      void setTimeout(() => mal?.({ code: 3 } as never), 1500);
  });
  await boton.click();
  await page.getByRole('combobox').fill('Zapo');
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText('tardó demasiado');
  await page.waitForTimeout(100);
  await expect(page.getByRole('combobox')).toBeFocused();
});

test('si la red se cuelga lo dice y devuelve el buscador', async ({ page, context }) => {
  await ubicar(context, QUERETARO);
  await page.goto('/cerca/');
  await page.route('**/cerca/*.json', () => {});
  await page.getByRole('button', { name: BOTON }).click();
  await expect(page.locator('[data-cerca] > [role=status]')).toContainText('Revisa tu conexión', {
    timeout: 15_000,
  });
  await expect(page.getByRole('combobox')).toBeVisible();
});

test('cambiar de combustible mientras bajan los precios no corta la búsqueda', async ({
  page,
  context,
}) => {
  await ubicar(context, QUERETARO);
  await page.goto('/cerca/');
  const boton = page.getByRole('button', { name: BOTON });
  const estado = page.locator('[data-cerca] > [role=status]');
  await boton.click();
  await expect(filas(page)).toHaveCount(20);
  let soltar = () => {};
  const espera = new Promise<void>((ya) => (soltar = ya));
  await page.route('**/cerca/*.json', async (ruta) => {
    await espera;
    await ruta.continue();
  });
  await boton.click();
  await expect(estado).toContainText('Buscando los precios');
  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect(estado).toContainText('Buscando los precios');
  soltar();
  await expect(estado).toContainText('con diésel');
});
