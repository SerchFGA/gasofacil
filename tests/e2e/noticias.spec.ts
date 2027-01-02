// Noticias y precios de la semana (T-022, RF-021).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';

/** Una nota nueva no obliga a tocar estas pruebas. */
const NOMBRES = readdirSync('src/content/noticias');
const NOTAS = NOMBRES.length;

const sinDesborde = () => document.documentElement.scrollWidth <= window.innerWidth;
const tipos = (textos: string[]) => textos.map((t) => JSON.parse(t)['@type']).sort();

test('del inicio a las noticias y a una nota, con su fecha y su fuente oficial', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Ver todas las noticias' }).click();
  await expect(page).toHaveURL('/noticias/');
  await expect(page.locator('[data-noticias] li')).toHaveCount(NOTAS);
  // Desde 640 px el menú trae sus ocho nombres.
  for (const width of [640, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(sinDesborde), String(width)).toBe(true);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('link', { name: /Sube el impuesto/ }).click();
  await expect(page).toHaveURL('/noticias/impuesto-gasolina-enero-2027/');
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /enero-2027\/$/);
  await expect(page.locator('.placa')).toContainText('Publicada el 1 de enero de 2027');
  await expect(page.locator('tbody tr', { hasText: 'Regular' })).toContainText('$6.9593');
  await expect(page.getByRole('link', { name: /Acuerdo 189\/2026/ })).toBeVisible();
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(tipos(ld)).toEqual(['BreadcrumbList', 'NewsArticle']);
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(sinDesborde)).toBe(true);
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('ninguna nota se sale de una pantalla de 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const f of NOMBRES) {
    await page.goto(`/noticias/${f.replace('.md', '')}/`);
    // El ancho de la ventana crece con lo que se sale en un celular: se mide cada pieza contra 320.
    const fuera = await page
      .locator('main :is(table, td, th, p, li, h1, h2, a)')
      .evaluateAll((es) => es.filter((e) => e.getBoundingClientRect().right > 320).length);
    expect(fuera, f).toBe(0);
  }
});

test('la semana: promedio, cambio, estados y fuente', async ({ page }) => {
  await page.goto('/noticias/precios-de-la-semana/');
  // La semilla: el 17 estaba 15 centavos arriba (el 16 falta a propósito).
  await expect(page.locator('[data-regular]')).toHaveText('$23.90');
  await expect(page.locator('.placa')).toContainText('bajó 15 centavos desde el 17 de diciembre');
  await expect(page.locator('[data-pais-semana] li')).toHaveCount(3);
  const bajo = page.getByRole('region', { name: 'Donde más bajó la regular' });
  await expect(bajo.getByRole('link', { name: 'Baja California' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Donde más subió la regular' })).toHaveCount(0);
  await expect(page.getByText(/^Fuente: Comisión Nacional de Energía/)).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(sinDesborde)).toBe(true);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('404, parámetros, sitemap y buscador', async ({ request }) => {
  expect((await request.get('/noticias/nada/')).status()).toBe(404);
  for (const ruta of ['/noticias/', '/noticias/precios-de-la-semana/']) {
    const r = await request.get(`${ruta}?x=1`, { maxRedirects: 0 });
    expect(r.status()).toBe(301);
  }
  const mapa = await (await request.get('/sitemap-estaticas.xml')).text();
  expect(mapa.match(/\/noticias\/[a-z0-9-]+\//g)).toHaveLength(NOTAS + 1);
  const { paginas } = await (await request.get('/lugares.json')).json();
  expect(paginas.filter((p: string[]) => p[2]!.startsWith('/noticias/'))).toHaveLength(NOTAS + 2);
});
