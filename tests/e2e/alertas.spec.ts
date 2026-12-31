// T-015 (RF-011): el interruptor de avisos en «Mis gasolineras». El navegador de prueba no tiene
// servicio de avisos y la semilla local no tiene la llave: la suscripción y la API son dobles.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const JUAREZ = '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/';
const API = '**/api/alertas/';
const interruptor = (page: Page) => page.getByRole('switch', { name: /Avisarme cuando baje/ });
const estado = (page: Page) => page.locator('[data-alertas-estado]');

interface Doble {
  permiso?: NotificationPermission;
  /** Lo que responde quien usa el teléfono al pedirle permiso. */
  responde?: NotificationPermission;
  sinSoporte?: boolean;
  /** La bandera ALERTAS_ACTIVAS, valga lo que valga en el sitio. */
  encendidas?: boolean;
}
/** Un navegador con avisos: guarda la suscripción en localStorage para que dure entre páginas. */
async function conAvisos(page: Page, o: Doble = {}) {
  await page.addInitScript(
    ({ permiso = 'default', responde = 'granted', sinSoporte, encendidas = true }) => {
      // Se pone antes de que corran los scripts de la página.
      new MutationObserver((_, o) => {
        const raiz = document.querySelector<HTMLElement>('[data-alertas]');
        if (!raiz) return;
        raiz.dataset.alertas = String(encendidas);
        o.disconnect();
      }).observe(document, { childList: true, subtree: true });
      if (sinSoporte) {
        Reflect.deleteProperty(window, 'PushManager');
        return;
      }
      const leer = (k: string) => localStorage.getItem(`doble:${k}`);
      Object.defineProperty(Notification, 'permission', {
        get: () => leer('permiso') ?? permiso,
        configurable: true,
      });
      Notification.requestPermission = async () => {
        localStorage.setItem('doble:permiso', responde);
        return responde;
      };
      const suscripcion = (n: string) => ({
        endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
        toJSON: () => ({
          endpoint: `https://fcm.googleapis.com/fcm/send/${n}`,
          keys: { p256dh: 'p', auth: `a${n}` },
        }),
        unsubscribe: async () => (localStorage.removeItem('doble:push'), true),
      });
      PushManager.prototype.getSubscription = async () =>
        (leer('push') ? suscripcion(leer('push')!) : null) as never;
      PushManager.prototype.subscribe = async () => {
        localStorage.setItem('doble:push', '1');
        return suscripcion('1') as never;
      };
    },
    o,
  );
}
/** La API de mentiras: anota lo que le llega y responde lo que se le diga. */
async function api(page: Page) {
  const llamadas: { metodo: string; datos: Record<string, unknown> }[] = [];
  const r = { llamadas, codigo: 201, caida: false };
  await page.route(API, async (ruta) => {
    if (r.caida) return ruta.abort();
    llamadas.push({ metodo: ruta.request().method(), datos: ruta.request().postDataJSON() });
    await ruta.fulfill({ status: ruta.request().method() === 'DELETE' ? 204 : r.codigo });
  });
  return r;
}
async function conGuardada(page: Page) {
  await page.goto(JUAREZ);
  await page.getByRole('button', { name: 'Guardar en mis gasolineras' }).click();
  await page.goto('/favoritos/');
  await expect(page.locator('[data-lista] li')).toHaveCount(1);
}

test('se activa con un toque, sigue la lista y el combustible, y se apaga', async ({ page }) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  // Nada sale del teléfono hasta que se toca.
  expect(servidor.llamadas).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  await expect(estado(page)).toContainText('Listo');
  // Aviso simplificado junto al interruptor: quién, qué, para qué y cómo se borra.
  const nota = page.locator('[data-alertas] .nota');
  await expect(nota).toContainText('Sergio Fernando González Aguirre');
  await expect(nota).toContainText('dirección de avisos');
  await expect(nota).toContainText('contar totales');
  await expect(nota).toContainText('Al apagarlos se borran');
  expect(servidor.llamadas).toEqual([
    {
      metodo: 'PUT',
      datos: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/1',
        keys: { p256dh: 'p', auth: 'a1' },
        producto: 'regular',
        seguidas: ['pl-9001-exp-es-2016'],
      },
    },
  ]);
  await expect(page.locator('[data-donde]')).toContainText('nuestro servidor');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(ancho).toBeLessThanOrEqual(0);

  await page.getByRole('button', { name: 'Diésel' }).click();
  await expect.poll(() => servidor.llamadas.at(-1)!.datos.producto).toBe('diesel');

  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  await expect
    .poll(() => servidor.llamadas.at(-1))
    .toEqual({
      metodo: 'DELETE',
      datos: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/1',
        keys: { p256dh: 'p', auth: 'a1' },
      },
    });
  expect(await page.evaluate(() => localStorage.getItem('doble:push'))).toBeNull();
  await page.reload();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
});

test('quitar la última gasolinera borra también los datos del servidor', async ({ page }) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: /^Guardada: / }).click();
  await expect.poll(() => servidor.llamadas.at(-1)!.metodo).toBe('DELETE');
  // Su parte de la página ya no se ve: lo dice el estado general.
  await expect(page.locator('[data-estado]')).toContainText('se borraron tus datos');
});

test('desde la ficha también se pone al día, y sin avisos activos no manda nada', async ({
  page,
}) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await page.goto(JUAREZ);
  const estrella = page.getByRole('button', { name: 'Guardar en mis gasolineras' });
  await estrella.click();
  await estrella.click();
  expect(servidor.llamadas).toEqual([]);
  await page.goto('/favoritos/');
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  await page.goto(JUAREZ);
  await estrella.click();
  await expect.poll(() => servidor.llamadas.at(-1)!.metodo).toBe('DELETE');
});

test('apagados sin internet, los datos se borran al volver la conexión', async ({ page }) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  servidor.caida = true;
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  await expect(estado(page)).toContainText('cuando vuelva la conexión');
  servidor.caida = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => servidor.llamadas.at(-1)!.metodo).toBe('DELETE');
  const total = servidor.llamadas.length;
  await page.reload();
  await expect(page.locator('[data-lista] li')).toHaveCount(1);
  expect(servidor.llamadas).toHaveLength(total);
});

test('si se quita el permiso en el navegador, al abrir se borran los datos', async ({ page }) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  await page.evaluate(() => {
    localStorage.setItem('doble:permiso', 'denied');
    localStorage.removeItem('doble:push');
  });
  await page.reload();
  await expect.poll(() => servidor.llamadas.at(-1)!.metodo).toBe('DELETE');
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
});

test('si el servidor no puede, no queda encendido ni suscrito', async ({ page }) => {
  await conAvisos(page);
  const servidor = await api(page);
  servidor.codigo = 503;
  await conGuardada(page);
  await interruptor(page).click();
  await expect(estado(page)).toContainText('No se pudieron activar');
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  expect(await page.evaluate(() => localStorage.getItem('doble:push'))).toBeNull();
});

test('sin permiso dice qué hacer; sin soporte no sale el interruptor', async ({
  page,
  context,
}) => {
  await conAvisos(page, { responde: 'denied' });
  const servidor = await api(page);
  await conGuardada(page);
  await interruptor(page).click();
  await expect(estado(page)).toContainText('bloqueados');
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'false');
  expect(servidor.llamadas).toEqual([]);

  const otra = await context.newPage();
  await conAvisos(otra, { sinSoporte: true });
  await otra.goto('/favoritos/');
  await expect(otra.locator('[data-lista] li')).toHaveCount(1);
  await expect(interruptor(otra)).toBeHidden();
});

test('la API no se deja usar desde fuera ni guarda copia', async ({ request, baseURL }) => {
  const cabeceras = { 'Content-Type': 'application/json' };
  const ajena = await request.put('/api/alertas/', {
    headers: { ...cabeceras, Origin: 'https://malo.mx' },
    data: '{}',
  });
  expect(ajena.status()).toBe(403);
  expect(ajena.headers()['cache-control']).toBe('no-store');
  const baja = await request.delete('/api/alertas/', {
    headers: { ...cabeceras, Origin: baseURL! },
    data: '{}',
  });
  expect(baja.status()).toBe(400);
  expect((await request.get('/api/alertas/')).status()).toBe(405);
});

test('un pedido de la página sí lleva su origen, aunque no diga de dónde viene', async ({
  page,
}) => {
  await page.goto('/favoritos/');
  const codigo = await page.evaluate(async () => {
    const r = await fetch('/api/alertas/', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    return r.status;
  });
  // 400 y no 403: pasó la revisión del origen y solo falló por el cuerpo vacío.
  expect(codigo).toBe(400);
});

test('desde la ficha se manda la lista cambiada', async ({ page }) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  await page.goto('/gasolineras/baja-california/tijuana/blvd-diaz-ordaz-142-pl-9006-exp-es-2016/');
  await page.getByRole('button', { name: 'Guardar en mis gasolineras' }).click();
  await expect
    .poll(() => servidor.llamadas.at(-1)!.datos.seguidas)
    .toEqual(['pl-9001-exp-es-2016', 'pl-9006-exp-es-2016']);
});

test('una lista ilegible no borra nada en el servidor', async ({ page }) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  const total = servidor.llamadas.length;
  await page.goto(JUAREZ);
  await page.evaluate(() => localStorage.setItem('gasofacil:favoritos', '[{"roto":1}]'));
  await page.goto('/favoritos/');
  await page.waitForLoadState('networkidle');
  expect(servidor.llamadas).toHaveLength(total);
});

test('retirados no se ofrecen, pero quien los tenía puede apagarlos', async ({ page }) => {
  await conAvisos(page, { encendidas: false });
  const servidor = await api(page);
  await conGuardada(page);
  await expect(interruptor(page)).toBeHidden();
  await page.evaluate(() => {
    localStorage.setItem('doble:push', '1');
    localStorage.setItem('doble:permiso', 'granted');
    const keys = { p256dh: 'p', auth: 'a1' };
    const endpoint = 'https://fcm.googleapis.com/fcm/send/1';
    localStorage.setItem('gasofacil:alertas', JSON.stringify({ endpoint, keys }));
  });
  await page.reload();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  await interruptor(page).click();
  await expect.poll(() => servidor.llamadas.at(-1)!.metodo).toBe('DELETE');
  await expect(estado(page)).toContainText('datos borrados');
  // No se ofrece volver a activarlos, porque no se podría.
  await expect(page.locator('[data-alertas] button')).toBeHidden();
  await expect(estado(page)).toBeFocused();
});

test('en iPhone sin instalar dice cómo recibirlos', async ({ browser, baseURL }) => {
  const contexto = await browser.newContext({
    baseURL,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
  });
  const page = await contexto.newPage();
  await conAvisos(page, { sinSoporte: true });
  await conGuardada(page);
  await expect(page.locator('[data-alertas-iphone]')).toBeVisible();
  await expect(interruptor(page)).toBeHidden();
  await contexto.close();
});

test('si el servidor no puede confirmarlos lo dice, sin apagarlos, y se quita al volver', async ({
  page,
}) => {
  await conAvisos(page);
  const servidor = await api(page);
  await conGuardada(page);
  await interruptor(page).click();
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  servidor.codigo = 502;
  await page.reload();
  await expect(estado(page)).toContainText('no pudimos confirmar tus avisos');
  await expect(interruptor(page)).toHaveAttribute('aria-checked', 'true');
  expect(servidor.llamadas.some((l) => l.metodo === 'DELETE')).toBe(false);
  servidor.codigo = 204;
  await page.reload();
  await expect.poll(() => servidor.llamadas.length).toBe(3);
  await expect(estado(page)).toBeEmpty();
});

test('una baja que el servidor rechaza no se repite en cada visita', async ({ page }) => {
  await conAvisos(page);
  await conGuardada(page);
  let bajas = 0;
  await page.route(API, async (ruta) => {
    if (ruta.request().method() === 'DELETE') bajas++;
    await ruta.fulfill({ status: 400 });
  });
  await interruptor(page).click();
  await expect(estado(page)).toContainText('No se pudieron activar');
  const antes = bajas;
  expect(antes).toBeGreaterThan(0);
  await page.reload();
  await expect(page.locator('[data-lista] li')).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  expect(bajas).toBe(antes);
});
