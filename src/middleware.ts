// Mientras el sitio no tenga dominio (SITIO_INDEXABLE apagado), toda respuesta del Worker lleva
// `X-Robots-Tag: noindex`, también las que no son HTML (sitemaps, redirecciones). robots.txt no
// bloquea nada: si bloqueara, Google no vería el noindex (T-013 bloque 2, ADR-15).
import { defineMiddleware } from 'astro:middleware';
import parametros from '../config/parametros.json';

export const onRequest = defineMiddleware(async (_contexto, siguiente) => {
  const respuesta = await siguiente();
  if (!parametros.SITIO_INDEXABLE) respuesta.headers.set('X-Robots-Tag', 'noindex');
  return respuesta;
});
