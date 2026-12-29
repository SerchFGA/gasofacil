// Estados y municipios del buscador (Buscador.astro). El navegador baja la lista una vez y filtra
// ahí mismo: lo que se escribe no sale del teléfono. Solo nombres públicos del catálogo del INEGI.
import type { APIRoute } from 'astro';
import { leerEntidades, leerLugares } from '../lib/datos/consultas';
import { baseDatos, cachear } from '../lib/datos/entorno';

export const prerender = false;

export const GET: APIRoute = async (contexto) => {
  // Sin parámetros, como las páginas: cada query sería otra llave de la caché y otra lectura.
  if (contexto.url.search !== '') return contexto.redirect(contexto.url.pathname, 301);
  const db = baseDatos();
  const [estados, municipios] = await Promise.all([leerEntidades(db), leerLugares(db)]);
  cachear(contexto, []);
  // Siempre fuera del buscador, también cuando SITIO_INDEXABLE se prenda: es un dato, no una página.
  const headers = { 'X-Robots-Tag': 'noindex' };
  return Response.json(
    {
      estados: estados.map((e) => [e.cve, e.nombre, e.slug]),
      municipios: municipios.map((m) => [m.cve_ent, m.nombre, m.slug, m.n]),
    },
    { headers },
  );
};
