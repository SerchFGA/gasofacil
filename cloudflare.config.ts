import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/worker.ts' with { type: 'cf-worker' };

// Worker de producción (T-013 bloque 2, ADR-14). D1 sin `dev.remote`: en local el binding apunta
// a la base local de `.cloudflare/state`, nunca a producción. El cron purga la caché de páginas
// cuando la ingesta publica una versión nueva (src/worker.ts). Solo workers.dev hasta el dominio.
export default defineConfig({
  worker: {
    name: 'gasofacil',
    compatibilityDate: '2026-12-08',
    compatibilityFlags: ['global_fetch_strictly_public'],
    entrypoint,
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ id: 'f3f0170b-886b-4048-aa78-d0402a4329c2' }),
    },
    triggers: [triggers.scheduled({ schedule: '*/15 * * * *' })],
    workersDev: true,
    previewUrls: false,
    cache: { enabled: true },
    observability: {
      enabled: true,
    },
  },
});
