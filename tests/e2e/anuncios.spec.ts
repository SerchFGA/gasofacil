// Con los anuncios apagados, ninguna página deja rastro de ellos (T-012, RF-012).
import { expect, test } from '@playwright/test';
import parametros from '../../config/parametros.json' with { type: 'json' };

test('apagados: ni hueco, ni rótulo, ni pedidos a Google', async ({ page }) => {
  test.skip(parametros.ANUNCIOS_ACTIVOS, 'los anuncios están encendidos');
  const aGoogle: string[] = [];
  page.on('request', (r) => {
    if (/google|doubleclick/.test(new URL(r.url()).host)) aGoogle.push(r.url());
  });
  for (const ruta of [
    '/',
    '/gasolineras/baja-california/',
    '/gasolineras/baja-california/tijuana/',
    '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/',
    '/marcas/g500/',
    '/cerca/',
    '/favoritos/',
    '/facturacion/g500/',
    '/privacidad/',
  ]) {
    await page.goto(ruta);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect(page.locator('.anuncio, .adsbygoogle'), ruta).toHaveCount(0);
  }
  expect(aGoogle).toEqual([]);
  // La última visitada es el aviso de privacidad, que tiene que decir lo mismo.
  await expect(page.locator('main')).toContainText('Hoy el sitio no muestra anuncios.');
});
