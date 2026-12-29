// Páginas sin dato propio en la ruta: el inicio y «cerca de mí».
import type { APIRoute } from 'astro';
import { responderSitemap } from '../lib/datos/respuesta-sitemap';
import { urlset } from '../lib/seo/sitemaps';

export const prerender = false;
export const GET: APIRoute = (contexto) =>
  responderSitemap(contexto, (sitio) => urlset([{ ruta: '/' }, { ruta: '/cerca/' }], sitio));
