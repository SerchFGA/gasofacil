// «Mis gasolineras» sin internet (T-014, RF-014, ADR-19). Vive en /favoritos/ para que solo mande
// sobre esa página: no ve «cerca de mí» (RN-06), ni las fichas, ni el resto del sitio.
//
// Guarda la página y los archivos que usa, nunca los precios ni la lista: esos ya están en el
// teléfono (`localStorage`). Abre lo guardado al instante y busca una versión nueva por detrás, que
// se ve en la siguiente visita. Una versión entra completa o no entra: así nunca queda una página
// guardada sin sus estilos. Si no pudo entrar, la siguiente visita va primero a la red: nadie se
// queda con una página vieja teniendo internet.
//
// Para retirarlo de los teléfonos no basta con borrar este archivo: hay que publicar aquí uno que
// borre la caché y llame a `self.registration.unregister()`.
const CACHE = 'mis-gasolineras';
const PAGINA = '/favoritos/';
/** Está en la caché si hay una versión nueva que no pudo entrar porque le faltó un archivo. */
const PENDIENTE = '/favoritos/pendiente';
/** Lo que se espera a la red antes de abrir lo guardado, en milisegundos. */
const ESPERA = 3000;
const ICONO = '/favicon.svg';
const ARCHIVO = /(?:\/_astro\/|["']\.\/)([\w.@-]+\.(?:js|css|woff2))/g;

/** Los archivos que usa una página, también los que piden sus estilos y sus scripts. */
async function archivosDe(html, leer) {
  const rutas = new Set([ICONO]);
  await leer(ICONO);
  const textos = [html];
  for (const texto of textos) {
    for (const [, nombre] of texto.matchAll(ARCHIVO)) {
      const ruta = `/_astro/${nombre}`;
      if (rutas.has(ruta)) continue;
      rutas.add(ruta);
      const respuesta = await leer(ruta);
      if (respuesta && !nombre.endsWith('.woff2')) textos.push(await respuesta.text());
    }
  }
  return rutas;
}

/** La página ya leída, con sus cabeceras menos las dos que dejan de ser ciertas al descomprimir. */
function completa(html, { headers }) {
  const cabeceras = new Headers(headers);
  cabeceras.delete('Content-Encoding');
  cabeceras.delete('Content-Length');
  return new Response(html, { headers: cabeceras });
}

async function actualizar() {
  const cache = await caches.open(CACHE);
  const respuesta = await fetch(PAGINA, { cache: 'no-cache' });
  if (!respuesta.ok || respuesta.redirected) throw new Error('sin página');
  const html = await respuesta.text();
  const guardada = await cache.match(PAGINA);
  const anterior = guardada && (await guardada.text());
  if (anterior === html) return void (await cache.delete(PENDIENTE));

  // Desde aquí se sabe que hay versión nueva; sin internet no se llega a este punto.
  await cache.put(PENDIENTE, new Response(''));
  const nuevos = await archivosDe(html, async (ruta) => {
    const ya = await cache.match(ruta);
    if (ya) return ya;
    const r = await fetch(ruta);
    if (!r.ok) throw new Error('falta un archivo');
    await cache.put(ruta, r);
    return cache.match(ruta);
  });
  await cache.put(PAGINA, completa(html, respuesta));
  await cache.delete(PENDIENTE);
  // Los de la versión anterior se quedan hasta el cambio siguiente: puede haber una pestaña que
  // los use.
  const viejos = anterior ? await archivosDe(anterior, (ruta) => cache.match(ruta)) : new Set();
  for (const pedido of await cache.keys()) {
    const ruta = new URL(pedido.url).pathname;
    if (ruta !== PAGINA && !nuevos.has(ruta) && !viejos.has(ruta)) await cache.delete(pedido);
  }
}

const guardado = async (ruta) =>
  (await caches.open(CACHE)).match(ruta, { ignoreVary: true }).catch(() => undefined);

/** Lo guardado al instante; si hay una versión que no pudo entrar, primero la red, con un plazo. */
async function abrir(pedido) {
  const pagina = await guardado(PAGINA);
  if (!pagina) return fetch(pedido);
  if (!(await guardado(PENDIENTE))) return pagina;
  try {
    // Se lee entera antes de mostrarla: el plazo no puede cortarla a la mitad.
    const nueva = await fetch(PAGINA, { signal: AbortSignal.timeout(ESPERA) });
    const html = await nueva.text();
    return nueva.ok ? completa(html, nueva) : pagina;
  } catch {
    return pagina;
  }
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(actualizar());
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { origin, pathname } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== self.location.origin) return;
  if (e.request.mode === 'navigate' && pathname === PAGINA) {
    e.respondWith(abrir(e.request));
    e.waitUntil(actualizar().catch(() => undefined));
  } else if (pathname.startsWith('/_astro/') || pathname === ICONO) {
    e.respondWith(guardado(pathname).then((r) => r ?? fetch(e.request)));
  }
});

// Avisos de precio (T-015, RF-011). Siempre se enseña algo, también si el mensaje no se entiende: un
// navegador retira el permiso a quien recibe un aviso y no lo muestra. La dirección que se abre está
// escrita aquí y no llega en el mensaje.
self.addEventListener('push', (e) => {
  let aviso = {};
  try {
    aviso = e.data?.json() ?? {};
  } catch {
    // Queda el texto general.
  }
  e.waitUntil(
    self.registration.showNotification(aviso.titulo || 'Hay cambios en tus gasolineras', {
      body: aviso.cuerpo || 'Abre «Mis gasolineras» para ver los precios.',
      icon: '/iconos/192.png',
      tag: 'precios',
      lang: 'es-MX',
    }),
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((ventanas) => {
      const abierta = ventanas.find((v) => new URL(v.url).pathname === PAGINA);
      return abierta ? abierta.focus() : self.clients.openWindow(PAGINA);
    }),
  );
});
