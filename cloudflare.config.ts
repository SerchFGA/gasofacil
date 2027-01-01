import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/worker.ts' with { type: 'cf-worker' };

// Worker de producción (T-013 bloque 2, ADR-14). D1 sin `dev.remote`: en local el binding apunta
// a la base local de `.cloudflare/state`, nunca a producción. El cron purga la caché de páginas
// cuando la ingesta publica una versión nueva (src/worker.ts). Solo responde en gasofacil.mx: en
// workers.dev sería una copia del sitio para los buscadores. `www` y gasofacil.com redirigen con
// una regla de su zona en Cloudflare (T-010).
export default defineConfig({
  worker: {
    name: 'gasofacil',
    compatibilityDate: '2026-12-08',
    compatibilityFlags: ['global_fetch_strictly_public'],
    entrypoint,
    env: {
      ASSETS: bindings.assets(),
      // Firma de los avisos de precio (T-015). Se sube con `cf deploy --secrets-file`; en local falta y
      // las alertas responden 503.
      VAPID_PRIVADA: bindings.secret(),
      // API de Ruteo del INEGI (T-019). Ya no se usa: las rutas salen de una tabla. Sigue declarado para
      // que un despliegue no borre el secreto; se quita cuando Sergio decida borrarlo.
      INEGI_TOKEN: bindings.secret(),
      DB: bindings.d1({ id: 'f3f0170b-886b-4048-aa78-d0402a4329c2' }),
    },
    triggers: [triggers.scheduled({ schedule: '*/15 * * * *' })],
    domains: ['gasofacil.mx'],
    workersDev: false,
    previewUrls: false,
    cache: { enabled: true },
    // Sin registro por visita: guardaba la IP y la ubicación aproximada de cada una. Quedan los
    // `console.log` del Worker (el resultado de la purga) y los errores. `redactQueryString` es
    // por si un enlace trae datos en la consulta.
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, invocationLogs: false },
      traces: { enabled: false },
    },
  },
});
