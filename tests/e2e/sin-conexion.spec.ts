// T-014 (RF-014): «Mis gasolineras» abre sin internet y el sitio se instala como app.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const JUAREZ = '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/';
const CACHE = 'mis-gasolineras';

/** Espera a que el teléfono tenga guardada la página completa. */
const lista = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(async (c) => {
        const r = await navigator.serviceWorker.getRegistration('/favoritos/');
        return Boolean(r?.active && (await (await caches.open(c)).match('/favoritos/')));
      }, CACHE),
    )
    .toBe(true);

async function guardada(page: Page) {
  await page.goto(JUAREZ);
  await page.getByRole('button', { name: 'Guardar en mis gasolineras' }).click();
  await lista(page);
}

test('sin internet abre con el último precio y su fecha, aunque nunca se haya entrado antes', async ({
  page,
  context,
}) => {
  await guardada(page);
  await context.setOffline(true);
  await page.goto('/favoritos/');
  const fila = page.locator('[data-lista] li');
  await expect(fila).toContainText('$23.09');
  await expect(page.locator('[data-fecha]')).toHaveText(
    'Precios de la CNE del 23 de diciembre de 2026.',
  );
  await expect(page.locator('[data-estado]')).toHaveText(
    'Estás sin conexión. Ves el último dato que se guardó.',
  );
  // Con sus estilos y su letra, no el HTML pelón.
  expect(
    await page.locator('.placa').evaluate((e) => getComputedStyle(e).backgroundColor),
  ).not.toBe('rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => document.fonts.check('16px Overpass'))).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // Sin internet se puede cambiar de combustible, quitar y deshacer; al volver se actualiza sola.
  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect(fila).toContainText('$25.86');
  const estrella = page.getByRole('button', { name: /^Guardada: / });
  await estrella.click();
  await expect(estrella).toHaveAttribute('aria-pressed', 'false');
  await estrella.click();
  await expect(estrella).toHaveAttribute('aria-pressed', 'true');
  await context.setOffline(false);
  await expect(page.locator('[data-estado]')).toHaveText('');
  await expect(fila).toContainText('Igual que el dato anterior');
});

test('lo guardado es solo la página: ni precios, ni otras rutas, ni «cerca de mí» (RN-06)', async ({
  page,
}) => {
  await guardada(page);
  await page.goto('/favoritos/');
  await expect(page.locator('[data-lista] li')).toContainText('Igual que el dato anterior');
  const rutas = await page.evaluate(
    async (c) => (await (await caches.open(c)).keys()).map((r) => new URL(r.url).pathname),
    CACHE,
  );
  expect(rutas).toContain('/favoritos/');
  expect(
    rutas.filter((r) => !/^\/(favoritos\/|favicon\.svg|_astro\/[^/]+\.(js|css|woff2))$/.test(r)),
  ).toEqual([]);
  for (const ruta of ['/', '/cerca/', JUAREZ]) {
    await page.goto(ruta);
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  }
});

test('una versión nueva entra completa o no entra', async ({ page, context }) => {
  await guardada(page);
  // Deja en el teléfono una versión «vieja» a la que le falta un archivo de la nueva.
  const falta = await page.evaluate(async (c) => {
    const cache = await caches.open(c);
    const html = await (await cache.match('/favoritos/'))!.text();
    await cache.put(
      '/favoritos/',
      new Response(html.replace('>Mis gasolineras</h1>', '>Vieja: Mis gasolineras</h1>'), {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }),
    );
    const letra = html.match(/\/_astro\/[\w.-]+\.woff2/)![0];
    await cache.delete(letra);
    // Un archivo de una versión todavía más vieja, que ya nadie usa.
    await cache.put('/_astro/viejisimo.js', new Response(''));
    return letra;
  }, CACHE);
  const titulo = page.getByRole('heading', { level: 1 });
  const enCache = () =>
    page.evaluate(
      async (c) =>
        (await (await (await caches.open(c)).match('/favoritos/'))!.text()).includes('Vieja: '),
      CACHE,
    );
  await context.route(`**${falta}`, (r) => r.abort());
  await page.goto('/favoritos/');
  await expect(titulo).toHaveText('Vieja: Mis gasolineras');
  await expect(page.locator('[data-lista] li')).toContainText('Igual que el dato anterior');
  const hay = (ruta: string) =>
    page.evaluate(
      async ([c, r]) => Boolean(await (await caches.open(c!)).match(r!)),
      [CACHE, ruta],
    );
  // La actualización ya falló y lo guardado sigue entero.
  await expect.poll(() => hay('/favoritos/pendiente')).toBe(true);
  expect(await enCache()).toBe(true);
  // Aunque siga fallando, con internet la siguiente visita trae la página nueva.
  await page.reload();
  await expect(titulo).toHaveText('Mis gasolineras');
  await context.unroute(`**${falta}`);
  await page.reload();
  await expect.poll(enCache).toBe(false);
  await expect.poll(() => hay('/favoritos/pendiente')).toBe(false);
  await expect.poll(() => hay('/_astro/viejisimo.js')).toBe(false);
  expect(await hay(falta)).toBe(true);
});

test('con mala señal abre lo guardado, no una pantalla en blanco', async ({ page, context }) => {
  await guardada(page);
  const pendiente = () =>
    page.evaluate(
      async (c) => Boolean(await (await caches.open(c)).match('/favoritos/pendiente')),
      CACHE,
    );
  // Abrir sin internet no deja marcada una versión pendiente: la siguiente apertura no espera.
  await context.setOffline(true);
  await page.goto('/favoritos/');
  await expect(page.locator('[data-estado]')).toContainText('Estás sin conexión');
  expect(await pendiente()).toBe(false);
  await context.setOffline(false);
  // Con una pendiente y una red que nunca contesta, abre lo guardado dentro del plazo.
  await page.evaluate(
    async (c) => (await caches.open(c)).put('/favoritos/pendiente', new Response('')),
    CACHE,
  );
  let pedida = false;
  await context.route('**/favoritos/', (r) => {
    if (r.request().serviceWorker()) pedida = true;
    else void r.continue();
  });
  await page.goto('/favoritos/', { timeout: 10_000 });
  await expect(page.locator('[data-lista] li')).toHaveCount(1);
  expect(pedida).toBe(true);
});

test('el sitio se puede instalar como app', async ({ page, request }) => {
  await page.goto('/');
  const ruta = await page.locator('link[rel="manifest"]').getAttribute('href');
  const r = await request.get(ruta!);
  expect(r.headers()['content-type']).toContain('application/manifest+json');
  const m = await r.json();
  expect(m).toMatchObject({ start_url: '/favoritos/', scope: '/', display: 'standalone' });
  for (const i of m.icons as { src: string; sizes: string }[]) {
    const lado = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return `${img.naturalWidth}x${img.naturalHeight}`;
    }, i.src);
    expect(lado).toBe(i.sizes);
  }
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  );
});

test('el botón de instalar solo sale si el navegador lo permite, y abre su aviso', async ({
  page,
}) => {
  await guardada(page);
  await page.goto('/favoritos/');
  const boton = page.getByRole('button', { name: 'Instalar' });
  await expect(page.locator('[data-lista] li')).toHaveCount(1);
  await expect(boton).toBeHidden();
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(e, {
      prompt: () => {
        document.body.dataset.pidio = 'si';
        return Promise.resolve({ outcome: 'accepted' });
      },
    });
    window.dispatchEvent(e);
  });
  await expect(boton).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await boton.click();
  await expect(page.locator('body')).toHaveAttribute('data-pidio', 'si');
  await expect(boton).toBeHidden();
});
