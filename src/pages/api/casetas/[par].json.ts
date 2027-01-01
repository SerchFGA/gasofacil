// `/api/casetas/{origen}_{destino}.json`: kilómetros y casetas entre dos ciudades (T-019, RF-019). La
// lógica y sus pruebas están en src/lib/casetas/casetas.ts.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { baseDatos } from '../../../lib/datos/entorno';
import { consultar } from '../../../lib/casetas/casetas';

export const prerender = false;

export const GET: APIRoute = ({ params, request }) =>
  consultar(params.par ?? '', request.headers.get('Sec-Fetch-Site'), {
    db: baseDatos(),
    token: (env as unknown as { INEGI_TOKEN?: string }).INEGI_TOKEN,
    ahora: new Date(),
    pedir: (url, init) => fetch(url, init),
  });
