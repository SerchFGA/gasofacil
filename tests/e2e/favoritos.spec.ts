// T-014 (RF-010): guardar y quitar gasolineras en el teléfono, y ver su cambio.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const JUAREZ = '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/';
const DATOS = '/gasolineras/baja-california/tijuana/precios.json';
const guardar = (page: Page) => page.getByRole('button', { name: 'Guardar en mis gasolineras' });

async function guardada(page: Page) {
  await page.goto(JUAREZ);
  await guardar(page).click();
  await expect(guardar(page)).toHaveAttribute('aria-pressed', 'true');
}

test('de la ficha a mis gasolineras: guarda, muestra el precio con su fecha y se queda', async ({
  page,
}) => {
  const pedidos: string[] = [];
  page.on('request', (r) => pedidos.push(new URL(r.url()).pathname));
  await guardada(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  pedidos.length = 0;
  await page.getByRole('link', { name: 'Ver mis gasolineras' }).click();
  await expect(page).toHaveURL('/favoritos/');
  const fila = page.locator('[data-lista] li');
  await expect(fila).toHaveCount(1);
  await expect(fila).toContainText('$23.09');
  const fecha = page.locator('[data-fecha]');
  await expect(fecha).toHaveText('Precios de la CNE del 23 de diciembre de 2026.');
  await expect(fila).toContainText('Igual que el dato anterior');
  // Al servidor va el municipio, nunca cuál gasolinera se sigue (RN-06).
  expect(pedidos).toContain(DATOS);
  expect(pedidos.filter((p) => p.includes('9001'))).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect(fila).toContainText('$25.86');
  await page.reload();
  await expect(fila).toContainText('$25.86');
  await fila.getByRole('link').click();
  await expect(page).toHaveURL(JUAREZ);
  await expect(guardar(page)).toHaveAttribute('aria-pressed', 'true');
});

test('dice cuánto bajó, y si falla la conexión deja el último precio con su fecha', async ({
  page,
}) => {
  await guardada(page);
  await page.route(`**${DATOS}`, async (r) => {
    const d = await (await r.fetch()).json();
    const e = d.estaciones.find((x: { id: string }) => x.id.startsWith('pl-9001-'));
    e.precios.regular = [2289, 0, [], 2309];
    d.fecha = '2026-12-24';
    await r.fulfill({ json: d });
  });
  await page.goto('/favoritos/');
  const fila = page.locator('[data-lista] li');
  await expect(fila).toContainText('Bajó $0.20 contra el dato anterior');
  const fecha = page.locator('[data-fecha]');
  await expect(fecha).toContainText('24 de diciembre de 2026');
  await page.unroute(`**${DATOS}`);
  await page.route(`**${DATOS}`, (r) => r.abort());
  await page.reload();
  await expect(page.getByText(/No se pudieron actualizar/)).toBeVisible();
  await expect(fila).toContainText('$22.89');
  await expect(fecha).toContainText('24 de diciembre de 2026');
});

test('quitar se puede deshacer; al volver a entrar ya no está', async ({ page }) => {
  await guardada(page);
  await page.goto('/favoritos/');
  const estrella = page.getByRole('button', { name: /^Guardada: / });
  await expect(page.locator('[data-lista] li')).toContainText('Igual que el dato anterior');
  await estrella.click();
  await expect(estrella).toHaveAttribute('aria-pressed', 'false');
  await estrella.click();
  await expect(estrella).toHaveAttribute('aria-pressed', 'true');
  await estrella.click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Todavía no guardas ninguna' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('la página no va en el buscador y sus datos no aceptan parámetros', async ({ request }) => {
  const r = await request.get('/favoritos/');
  expect(await r.text()).toContain('<meta name="robots" content="noindex,follow"');
  expect(r.headers()['permissions-policy']).toContain('geolocation=()');
  expect(await (await request.get('/sitemap-estaticas.xml')).text()).not.toContain('favoritos');
  const d = await request.get(DATOS);
  expect(d.headers()['x-robots-tag']).toBe('noindex');
  expect((await request.get(`${DATOS}?x=1`, { maxRedirects: 0 })).status()).toBe(301);
  expect((await request.get(DATOS.replace('tijuana', 'nada'))).status()).toBe(404);
});

test('la lista abierta se entera de otra pestaña y no pierde el foco al actualizar', async ({
  page,
  context,
}) => {
  await guardada(page);
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  await page.route(`**${DATOS}`, async (r) => {
    await espera;
    await r.continue();
  });
  await page.goto('/favoritos/');
  const estrella = page.getByRole('button', { name: /^Guardada: / });
  await estrella.focus();
  soltar();
  await expect(page.locator('[data-lista] li')).toContainText('Igual que el dato anterior');
  await expect(estrella).toBeFocused();
  const otra = await context.newPage();
  await otra.goto(JUAREZ);
  await guardar(otra).click();
  await expect(page.getByRole('heading', { name: 'Todavía no guardas ninguna' })).toBeVisible();
});

test('mis gasolineras no se mueve al pintar la lista ni el mensaje de vacío (RNF-02)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { cls: number };
    w.cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.cls += (e as unknown as { value: number }).value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  // Sin la letra del sitio: aquí solo se mide lo que mueve la lista.
  await page.route('**/*.woff2', (r) => r.abort());
  // El script tarda, como en una red de celular: la página ya se pintó sin la lista.
  await page.route('**/_astro/*.js', async (r) => {
    await new Promise((listo) => setTimeout(listo, 400));
    await r.continue();
  });
  const cls = async () => {
    await page.waitForTimeout(300);
    return page.evaluate(() => (window as unknown as { cls: number }).cls);
  };
  await page.goto('/favoritos/');
  await expect(page.getByText('Todavía no guardas ninguna')).toBeVisible();
  expect(await cls()).toBeLessThan(0.05);

  await page.goto(JUAREZ);
  await page.getByRole('button', { name: 'Guardar en mis gasolineras' }).click();
  await page.goto('/favoritos/');
  await expect(page.locator('[data-lista] li')).toContainText('$23.09');
  await expect(page.getByText(/^Fuente: Comisión Nacional de Energía/)).toBeVisible();
  expect(await cls()).toBeLessThan(0.05);
});

test('la recién quitada se puede recuperar aunque otra pestaña abra la lista', async ({
  page,
  context,
}) => {
  await guardada(page);
  await page.goto('/favoritos/');
  const fila = page.locator('[data-lista] li');
  await expect(fila).toContainText('Igual que el dato anterior');
  const estrella = page.getByRole('button', { name: /^Guardada: / });
  await estrella.click();
  await expect(estrella).toHaveAttribute('aria-pressed', 'false');
  // Otra pestaña guarda algo distinto: aquí llega el aviso del navegador.
  const otra = await context.newPage();
  await otra.goto('/gasolineras/baja-california/tijuana/');
  await otra.locator('ol.lista a').filter({ hasNotText: 'Juarez 107' }).first().click();
  await guardar(otra).click();
  await expect(fila).toHaveCount(2);
  await expect(page.locator('[data-quitar][aria-pressed="false"]')).toHaveCount(1);
  await page.locator('[data-quitar][aria-pressed="false"]').click();
  await page.reload();
  await expect(fila).toHaveCount(2);
});

test('la lista no se mueve al llegar los precios ni al ofrecer instalarla (RNF-02)', async ({
  page,
}) => {
  await guardada(page);
  const fila = page.locator('[data-lista] li');
  // Desde la segunda visita: en la primera, la fila crece al saber su cambio.
  await page.goto('/favoritos/');
  await expect(fila).toContainText('Igual que el dato anterior');
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  await page.route(`**${DATOS}`, async (r) => {
    await espera;
    await r.continue();
  });
  await page.reload();
  await expect(fila).toBeVisible();
  // Con lector de pantalla se anuncia; a la vista, los precios guardados ya dicen su fecha.
  await expect(page.locator('[data-estado]')).toHaveText('Actualizando precios…');
  const fuente = page.getByText(/^Fuente: Comisión Nacional de Energía/);
  const y = async () => [(await fila.boundingBox())!.y, (await fuente.boundingBox())!.y];
  const antes = await y();
  soltar();
  await expect(page.locator('[data-estado]')).toHaveText('');
  await page.evaluate(() =>
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })),
  );
  await expect(page.getByRole('button', { name: 'Instalar' })).toBeVisible();
  expect(await y()).toEqual(antes);
});

test('los avisos no mueven la lista y uno no borra al otro (RNF-02)', async ({ page, context }) => {
  await guardada(page);
  const fila = page.locator('[data-lista] li');
  await page.goto('/favoritos/');
  await expect(fila).toContainText('Igual que el dato anterior');
  const estado = page.locator('[data-estado]');
  await expect(estado).toHaveText('');
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  await page.route(`**${DATOS}`, async (r) => {
    await espera;
    await r.abort();
  });
  await page.reload();
  await expect(estado).toHaveText('Actualizando precios…');
  const y = async () => (await fila.boundingBox())!.y;
  const antes = await y();
  const estrella = page.getByRole('button', { name: /^Guardada: / });
  await estrella.click();
  await expect(estado).toHaveText('Quitada. Toca la estrella otra vez para recuperarla.');
  // La respuesta llega con el aviso de «Quitada» a la vista: se ven los dos.
  soltar();
  await expect(estado).toContainText('No se pudieron actualizar');
  await expect(estado).toContainText('Quitada.');
  await expect(estado).toBeInViewport({ ratio: 1 });
  expect(await y()).toBe(antes);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // Otra pestaña la vuelve a guardar: el aviso de «Quitada» ya no es cierto.
  const otra = await context.newPage();
  await otra.goto(JUAREZ);
  await guardar(otra).click();
  await expect(estrella).toHaveAttribute('aria-pressed', 'true');
  await expect(estado).not.toContainText('Quitada.');
  await expect(estado).toContainText('No se pudieron actualizar');
});

test('al volver la conexión trae los precios sin perder la recién quitada (RF-010)', async ({
  page,
}) => {
  await guardada(page);
  await page.route(`**${DATOS}`, (r) => r.abort());
  await page.goto('/favoritos/');
  const estado = page.locator('[data-estado]');
  await expect(estado).toContainText('No se pudieron actualizar');
  const estrella = page.getByRole('button', { name: /^Guardada: / });
  await estrella.click();
  await page.unroute(`**${DATOS}`);
  await page.route(`**${DATOS}`, async (r) => {
    const d = await (await r.fetch()).json();
    const e = d.estaciones.find((x: { id: string }) => x.id.startsWith('pl-9001-'));
    e.precios.regular = [2289, 0, [], 2309];
    await r.fulfill({ json: d });
  });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('[data-lista] li')).toContainText('$22.89');
  await expect(estado).toHaveText('Quitada. Toca la estrella otra vez para recuperarla.');
  await expect(estrella).toHaveAttribute('aria-pressed', 'false');
  const enTelefono = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('gasofacil:favoritos') ?? '[]').length);
  expect(await enTelefono()).toBe(0);
  await estrella.click();
  await expect(estado).toHaveText('Guardada otra vez.');
  expect(await enTelefono()).toBe(1);
});

test('si otra pestaña quita la que se acaba de recuperar, «Guardada otra vez» se va', async ({
  page,
  context,
}) => {
  await guardada(page);
  await page.goto('/favoritos/');
  await expect(page.locator('[data-lista] li')).toContainText('Igual que el dato anterior');
  const estado = page.locator('[data-estado]');
  const estrella = page.getByRole('button', { name: /^Guardada: / });
  await estrella.click();
  await estrella.click();
  await expect(estado).toHaveText('Guardada otra vez.');
  const otra = await context.newPage();
  await otra.goto(JUAREZ);
  await guardar(otra).click();
  await expect(guardar(otra)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-lista] li')).toHaveCount(0);
  await expect(estado).toHaveText('');
});

test('con una lista larga el aviso se ve y no tapa lo que se enfoca ni lo que se toca (RNF-04)', async ({
  page,
}) => {
  await guardada(page);
  await page.evaluate(() => {
    const lista = JSON.parse(localStorage.getItem('gasofacil:favoritos')!);
    for (let i = 0; i < 15; i++) lista.push({ ...lista[0], id: `${lista[0].id}${i}` });
    localStorage.setItem('gasofacil:favoritos', JSON.stringify(lista));
  });
  await page.route(`**${DATOS}`, (r) => r.abort());
  await page.goto('/favoritos/');
  const filas = page.locator('[data-lista] li');
  await expect(filas).toHaveCount(16);
  const estado = page.locator('[data-estado]');
  await expect(estado).toContainText('No se pudieron actualizar');
  await expect(estado).toBeInViewport({ ratio: 1 });
  // El borde de abajo de lo activo queda arriba del aviso.
  const tapado = () =>
    page.evaluate(() => {
      const activo = document.activeElement!.getBoundingClientRect();
      return activo.bottom > document.querySelector('[data-estado]')!.getBoundingClientRect().top;
    });
  // La última estrella que se ve completa: al crecer el aviso le caería encima.
  const estrellas = page.locator('[data-quitar]');
  const n = await page.evaluate(() => {
    const tope = document.querySelector('[data-estado]')!.getBoundingClientRect().top;
    const b = [...document.querySelectorAll('[data-quitar]')];
    return b.findLastIndex((e) => e.getBoundingClientRect().bottom < tope);
  });
  await page.evaluate(
    (k) => document.querySelectorAll<HTMLElement>('[data-quitar]')[k]!.click(),
    n,
  );
  await expect(estado).toContainText('Quitada.');
  const [estrella, aviso] = [await estrellas.nth(n).boundingBox(), await estado.boundingBox()];
  expect(estrella!.y + estrella!.height).toBeLessThanOrEqual(aviso!.y);
  // Con los dos avisos juntos, que es cuando más ocupa.
  await filas.first().getByRole('link').focus();
  for (let i = 0; i < 28; i++) {
    await page.keyboard.press('Tab');
    expect(await tapado(), `tabulación ${i + 1}`).toBe(false);
  }
});

test('la página no manda que la gasolinera viene de la lista guardada (RN-06)', async ({
  page,
}) => {
  const ficha = '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/';
  await page.goto(ficha);
  await page.getByRole('button', { name: 'Guardar en mis gasolineras' }).click();
  await page.goto('/favoritos/');
  await page.locator('[data-lista] li').getByRole('link').click();
  await expect(page).toHaveURL(ficha);
  // Lo que leería la estadística en la página de destino (ADR-20).
  expect(await page.evaluate(() => document.referrer)).toBe('');
});

test('tu ahorro compara las guardadas en el teléfono, con sus litros y combustible', async ({
  page,
}) => {
  await guardada(page);
  await page.goto('/favoritos/');
  const ahorro = page.locator('[data-ahorro]');
  await expect(page.locator('[data-lista] li')).toContainText('Igual que el dato anterior');
  await expect(ahorro).toBeHidden(); // Con una sola no hay qué comparar.

  await page.evaluate(() => {
    const [f] = JSON.parse(localStorage.getItem('gasofacil:favoritos')!);
    const otra = {
      ...f,
      id: 'pl-1-x',
      nombre: 'Calle Inventada',
      ruta: f.ruta.replace('9001', '1'),
    };
    localStorage.setItem('gasofacil:favoritos', JSON.stringify([f, otra]));
    localStorage.setItem('gasofacil:litros', '50');
  });
  await page.route(`**${DATOS}`, async (r) => {
    const d = await (await r.fetch()).json();
    const e = d.estaciones.find((x: { id: string }) => x.id.startsWith('pl-9001-'));
    e.precios = { regular: [2300, 0, [], 2300], diesel: [2600, 0, [], 2600] };
    const precios = { regular: [2350, 0, [], 2350], diesel: [2600, 0, [], 2600] };
    d.estaciones.push({ ...e, id: 'pl-1-x', nombre: 'Calle Inventada', precios });
    await r.fulfill({ json: d });
  });
  const pedidos: string[] = [];
  page.on('request', (r) => r.method() !== 'GET' && pedidos.push(r.url()));
  await page.reload();
  await expect(ahorro).toContainText('$25.00 menos');
  await expect(ahorro).toContainText('50 litros de regular');
  await expect(ahorro).toContainText('Calle Inventada');
  await expect(ahorro).toContainText('23 de diciembre de 2026');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect(ahorro).toBeHidden(); // Mismo precio: no hay ahorro que decir.
  await page.getByRole('button', { name: 'Regular' }).click();
  await expect(ahorro).toBeVisible();
  await page.getByRole('button', { name: 'Guardada: Calle Inventada' }).click();
  await expect(ahorro).toBeHidden(); // La recién quitada ya no cuenta.
  expect(pedidos).toEqual([]);
});
