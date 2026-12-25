// Entrada del Worker de producción (T-013 bloque 2, ADR-15): el `fetch` de Astro más un cron que
// purga la caché de páginas cuando la ingesta publicó una versión nueva de los datos. La caché de
// Workers solo se purga desde el propio Worker, así que la ingesta de GitHub Actions deja el
// marcador en D1 (`version_datos`) y este cron lo compara cada 15 minutos.
import { cache } from 'cloudflare:workers';
import servidor from '@astrojs/cloudflare/entrypoints/server';
import { purgarSiCambio } from './lib/purga/purga';

interface Entorno {
  DB: D1Database;
}

export default {
  fetch(request: Request, env: Entorno, ctx: ExecutionContext) {
    return servidor.fetch(request, env as never, ctx);
  },
  async scheduled(_evento: ScheduledController, env: Entorno) {
    // Con await y revisando el resultado: la versión se guarda solo si la purga respondió bien.
    const resultado = await purgarSiCambio(env.DB, (o) => cache.purge(o), new Date());
    // Solo el resultado: ni SQL ni datos.
    console.log('purga', resultado);
  },
} satisfies ExportedHandler<Entorno>;
