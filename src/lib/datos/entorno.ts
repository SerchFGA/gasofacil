// Acceso a la D1 del Worker para las páginas, y la caché de rutas con sus etiquetas (ADR-14).
// La purga del cron borra la etiqueta `datos`; las demás permiten purgar una página suelta.
import { env } from 'cloudflare:workers';
import parametros from '../../../config/parametros.json';
import type { BaseDatos } from './consultas';

export function baseDatos(): BaseDatos {
  return (env as unknown as { DB: BaseDatos }).DB;
}

export function cachear(
  astro: { cache: { set(o: { maxAge: number; swr: number; tags: string[] }): void } },
  etiquetas: string[],
): void {
  astro.cache.set({
    maxAge: parametros.CACHE_MAX_AGE_S,
    swr: parametros.CACHE_SWR_S,
    tags: ['datos', ...etiquetas],
  });
}
