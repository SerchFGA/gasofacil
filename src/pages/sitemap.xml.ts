// Índice de sitemaps (T-010, RF-009). Las fichas entran por estado, según SITEMAP_ESTADOS.
import type { APIRoute } from 'astro';
import parametros from '../../config/parametros.json';
import { responderSitemap } from '../lib/datos/respuesta-sitemap';
import { indiceSitemaps } from '../lib/seo/sitemaps';

export const prerender = false;
export const GET: APIRoute = (contexto) =>
  responderSitemap(contexto, (sitio) => indiceSitemaps(parametros.SITEMAP_ESTADOS, sitio));
