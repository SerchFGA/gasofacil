// Respuesta común de los sitemaps: sin parámetros (cada query sería otra lectura de D1), con la
// caché de las páginas de datos y su purga.
import type { APIContext } from 'astro';
import { cachear } from './entorno';

export async function responderSitemap(
  contexto: APIContext,
  armar: (sitio: URL | string) => Promise<string> | string,
): Promise<Response> {
  if (contexto.url.search !== '') return contexto.redirect(contexto.url.pathname, 301);
  const xml = await armar(contexto.site ?? 'https://gasofacil.mx');
  cachear(contexto, []);
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
}
