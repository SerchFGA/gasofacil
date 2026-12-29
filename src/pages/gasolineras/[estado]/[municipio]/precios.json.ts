// Precios de todas las estaciones de un municipio, para los favoritos (RF-010). Se pide el municipio
// y no la estación: la lista guardada no sale del teléfono.
import type { APIRoute } from 'astro';
import { baseDatos, cachear } from '../../../../lib/datos/entorno';
import { leerPreciosMunicipio } from '../../../../lib/datos/precios-municipio';

export const prerender = false;

// Siempre fuera del buscador: es un dato, no una página.
const headers = { 'X-Robots-Tag': 'noindex' };
const error = (status: number) =>
  new Response(null, { status, headers: { ...headers, 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async (contexto) => {
  if (contexto.url.search !== '') return contexto.redirect(contexto.url.pathname, 301);
  const { estado = '', municipio = '' } = contexto.params;
  try {
    const respuesta = await leerPreciosMunicipio(baseDatos(), estado, municipio);
    if (!respuesta) return error(404);
    cachear(contexto, []);
    return Response.json(respuesta, { headers });
  } catch {
    // Sin registro a propósito: la ruta dice qué municipio sigue quien la pide.
    return error(503);
  }
};
