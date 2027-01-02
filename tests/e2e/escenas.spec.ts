// Noticias y guías con ilustraciones (T-023, RF-018, RF-021).
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('cada tarjeta trae su dibujo, se abre tocando el dibujo y nada se sale', async ({ page }) => {
  for (const [ruta, lista] of [
    ['/noticias/', '[data-noticias]'],
    ['/guias/', '[data-guias]'],
    ['/guias/litros-completos/', 'nav[aria-labelledby=otras]'],
    ['/', '.guias'],
  ] as const) {
    await page.goto(ruta);
    const tarjetas = page.locator(`${lista} li`);
    const n = await tarjetas.count();
    expect(n, ruta).toBeGreaterThan(2);
    await expect(page.locator(`${lista} li > .dibujo > [data-escena]`)).toHaveCount(n);
    for (const width of [320, 360, 640, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const fuera = await page
        .locator('main :is(h1, h2, h3, p, a, li, .placa, [data-escena])')
        .evaluateAll(
          (es, w) =>
            es
              .filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > w)
              .map((e) => e.textContent!.trim().slice(0, 40)),
          width,
        );
      expect(fuera, `${ruta} ${width}`).toEqual([]);
    }
    // Oculto para el lector de pantalla: el título ya dice el tema.
    await expect(page.locator('[data-escena]:not([aria-hidden=true])')).toHaveCount(0);
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/guias/');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  // La respuesta sigue en la primera pantalla con el dibujo arriba, también en la nota más larga.
  for (const [ruta, respuesta] of [
    ['/guias/litros-completos/', '.respuesta'],
    ['/guias/gasolina-en-la-frontera/', '.respuesta'],
    ['/noticias/multas-profeco-gasolineras-2027/', '.respuesta'],
    ['/noticias/pago-digital-gasolineras-2027/', '.respuesta'],
    ['/noticias/casetas-sin-efectivo-2027/', '.respuesta'],
    ['/noticias/precios-de-la-semana/', '[data-regular]'],
  ] as const) {
    await page.goto(ruta);
    const r = (await page.locator(`.placa ${respuesta}`).first().boundingBox())!;
    expect(r.y + r.height, ruta).toBeLessThan(640);
  }
  await page.goto('/noticias/');
  // El enlace cubre toda la tarjeta: se toca el punto, como un dedo.
  const dibujo = page.locator('[data-noticias] li').nth(1).locator('.dibujo');
  await dibujo.scrollIntoViewIfNeeded();
  const c = (await dibujo.boundingBox())!;
  await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
  await expect(page).toHaveURL(/\/noticias\/[a-z0-9-]+\/$/);
});
