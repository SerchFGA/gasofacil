import type { APIRoute } from 'astro';
import { baseDatos } from '../lib/datos/entorno';
import { responderSitemap } from '../lib/datos/respuesta-sitemap';
import { leerGeografiaSitemap } from '../lib/datos/sitemaps';
import { urlset } from '../lib/seo/sitemaps';

export const prerender = false;
export const GET: APIRoute = (contexto) =>
  responderSitemap(contexto, async (sitio) =>
    urlset(await leerGeografiaSitemap(baseDatos()), sitio),
  );
