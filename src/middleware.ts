// Cabeceras de toda respuesta del Worker. Con SITIO_INDEXABLE apagado lleva `X-Robots-Tag:
// noindex`, también en lo que no es HTML; robots.txt no bloquea nada: si bloqueara, Google no vería
// el noindex (T-013 bloque 2, ADR-15). La ubicación solo se puede pedir en `/cerca/` (RN-06) y
// ninguna página se puede meter en el marco de otro sitio.
import { defineMiddleware } from 'astro:middleware';
import parametros from '../config/parametros.json';
import { politicaPermisos } from './lib/seo/cabeceras';

export const onRequest = defineMiddleware(async (contexto, siguiente) => {
  const ruta = contexto.url.pathname;
  const respuesta = await siguiente();
  if (!parametros.SITIO_INDEXABLE) respuesta.headers.set('X-Robots-Tag', 'noindex');
  respuesta.headers.set('Permissions-Policy', politicaPermisos(ruta));
  respuesta.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  respuesta.headers.set('X-Content-Type-Options', 'nosniff');
  return respuesta;
});
