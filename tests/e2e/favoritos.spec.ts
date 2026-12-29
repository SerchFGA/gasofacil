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
