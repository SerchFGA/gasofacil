// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import { cacheCloudflare } from '@astrojs/cloudflare/cache';

// Sin sesiones ni Cloudflare Images: el adaptador los pide por omisión y crearían un KV y un
// binding sin uso (T-009). La caché de rutas va a la caché de Workers, purgada por el cron de
// src/worker.ts (ADR-14).
export default defineConfig({
  site: 'https://gasofacil.mx',
  trailingSlash: 'always',
  adapter: cloudflare({ imageService: 'passthrough' }),
  session: false,
  // Los estilos van en el HTML: tras publicar, una página puede pedir por un minuto una hoja que esa
  // versión no tiene. Son de 3 a 6 KB comprimidos y se ahorra una petición antes de pintar.
  build: { inlineStylesheets: 'always' },
  cache: { provider: cacheCloudflare() },
});
