// Entrada del Worker de producción (T-013 bloque 2, ADR-15): el `fetch` de Astro más un cron que
// purga la caché de páginas cuando la ingesta publicó una versión nueva de los datos. La caché de
// Workers solo se purga desde el propio Worker, así que la ingesta de GitHub Actions deja el
// marcador en D1 (`version_datos`) y este cron lo compara cada 15 minutos.
//
// `cache.purge` llamado desde `scheduled` responde `success` y no borra nada (medido el
// 2026-12-28 UTC con un Worker de prueba). Por eso el cron se llama a sí mismo con `ctx.exports`
// y la purga corre dentro de esa petición: medido por este mismo camino, borró 3 de 3 veces,
// mientras la llamada directa desde el mismo cron no borró ninguna.
import { cache } from 'cloudflare:workers';
import servidor from '@astrojs/cloudflare/entrypoints/server';
import parametros from '../config/parametros.json';
import type { BaseDatos } from './lib/datos/consultas';
import { purgarSiCambio, type Purgar } from './lib/purga/purga';
import { avisar } from './lib/push/avisar';

interface Entorno {
  DB: D1Database;
  VAPID_PRIVADA?: string;
}

/** Lo que el cron se manda a sí mismo. Solo el código del Worker pone `props`, nunca una visita. */
interface Propiedades {
  etiquetasPurga?: string[];
}
type Yo = (o: { props: Propiedades }) => {
  fetch(url: string, init: RequestInit): Promise<Response>;
};

function purgarPorDentro(ctx: ExecutionContext): Purgar {
  return async ({ tags }) => {
    const yo = (ctx.exports as unknown as { default: Yo }).default;
    const r = await yo({ props: { etiquetasPurga: tags } }).fetch('https://interno/', {
      method: 'POST',
    });
    return { success: r.status === 204 };
  };
}

export default {
  async fetch(request: Request, env: Entorno, ctx: ExecutionContext) {
    const tags = (ctx.props as Propiedades | undefined)?.etiquetasPurga;
    if (tags) {
      const { success } = await cache.purge({ tags });
      return new Response(null, {
        status: success ? 204 : 502,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    return servidor.fetch(request, env as never, ctx);
  },
  async scheduled(_evento: ScheduledController, env: Entorno, ctx: ExecutionContext) {
    // Con await y revisando el resultado: la versión se guarda solo si la purga respondió bien.
    const resultado = await purgarSiCambio(env.DB, purgarPorDentro(ctx), new Date());
    // Solo el resultado: ni SQL ni datos.
    console.log('purga', resultado);
    // Después de la purga: el aviso no debe llegar antes que el precio en la página (T-015). No lanza
    // y devuelve solo conteos.
    const avisos = await avisar({
      db: env.DB as unknown as BaseDatos,
      privada: env.VAPID_PRIVADA,
      publica: parametros.VAPID_PUBLICA,
      activas: parametros.ALERTAS_ACTIVAS,
      ahora: new Date(),
      pedir: (url, init) => fetch(url, init),
    });
    if (avisos.estado === 'error' || avisos.revisadas > 0 || avisos.borradas > 0)
      console.log('alertas', JSON.stringify(avisos));
  },
} satisfies ExportedHandler<Entorno>;
