// Qué códigos postales hay en cada municipio, para el buscador. Va aparte de /lugares.json porque
// solo se baja si alguien escribe un número. Salen del DENUE; el código escrito no sale del teléfono.
import type { APIRoute } from 'astro';
import { leerCodigos } from '../lib/datos/consultas';
import { baseDatos, cachear } from '../lib/datos/entorno';

export const prerender = false;

export const GET: APIRoute = async (contexto) => {
  if (contexto.url.search !== '') return contexto.redirect(contexto.url.pathname, 301);
  const codigos = await leerCodigos(baseDatos());
  cachear(contexto, []);
  return Response.json(
    codigos.map((c) => [c.cve_ent, c.slug, c.codigos]),
    { headers: { 'X-Robots-Tag': 'noindex' } },
  );
};
