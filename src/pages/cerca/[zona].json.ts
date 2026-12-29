// Las estaciones de una zona de un grado (T-013 bloque 3, ADR-16). El teléfono pide las que lo
// rodean y calcula ahí la distancia (RN-06). Aquí no se escribe nada en registros: la zona va en la
// ruta y dice por dónde anda quien la pide.
import type { APIRoute } from 'astro';
import { armarZona } from '../../lib/cerca/respuesta';
import { leerNombreZona } from '../../lib/cerca/zonas';
import { leerZona } from '../../lib/datos/consultas';
import { baseDatos, cachear } from '../../lib/datos/entorno';

export const prerender = false;

// Siempre fuera del buscador, también cuando SITIO_INDEXABLE se prenda: es un dato, no una página.
const headers = { 'X-Robots-Tag': 'noindex' };
const error = (status: number) =>
  new Response(null, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async (contexto) => {
  const zona = leerNombreZona(contexto.params.zona ?? '');
  if (!zona) return error(404);
  if (contexto.url.search !== '')
    return new Response(null, {
      status: 301,
      headers: { ...headers, Location: contexto.url.pathname },
    });
  try {
    const respuesta = armarZona(await leerZona(baseDatos(), zona.lat, zona.lon));
    cachear(contexto, []);
    return Response.json(respuesta, { headers });
  } catch {
    // Sin registro a propósito: el error traería la ruta.
    return error(503);
  }
};
