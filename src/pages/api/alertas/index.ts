// `/api/alertas/`: alta, cambio y baja de los avisos de precio (T-015, RF-011). La lógica y sus
// pruebas están en src/lib/push/alertas.ts.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import parametros from '../../../../config/parametros.json';
import { baseDatos } from '../../../lib/datos/entorno';
import { atender } from '../../../lib/push/alertas';

export const prerender = false;

export const ALL: APIRoute = ({ request }) =>
  atender(request, {
    db: baseDatos(),
    privada: (env as unknown as { VAPID_PRIVADA?: string }).VAPID_PRIVADA,
    publica: parametros.VAPID_PUBLICA,
    activas: parametros.ALERTAS_ACTIVAS,
    ahora: new Date(),
    pedir: (url, init) => fetch(url, init),
  });
