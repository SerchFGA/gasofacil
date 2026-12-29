// Fichas indexables de un estado. Uno que no está en SITEMAP_ESTADOS es 404 sin tocar D1.
import type { APIRoute } from 'astro';
import parametros from '../../config/parametros.json';
import { baseDatos } from '../lib/datos/entorno';
import { responderSitemap } from '../lib/datos/respuesta-sitemap';
import { leerFichasSitemap } from '../lib/datos/sitemaps';
import { urlset } from '../lib/seo/sitemaps';

export const prerender = false;
export const GET: APIRoute = (contexto) => {
  const ent = contexto.params.ent ?? '';
  if (!parametros.SITEMAP_ESTADOS.includes(ent)) return new Response(null, { status: 404 });
  return responderSitemap(contexto, async (sitio) =>
    urlset(await leerFichasSitemap(baseDatos(), ent), sitio),
  );
};
