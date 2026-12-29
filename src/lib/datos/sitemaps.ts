// Lo que va en los sitemaps (T-010, RF-009): las mismas rutas canónicas y la misma regla de
// indexación (RN-05) que usan las páginas. Lee solo las vistas públicas (RN-03).
import { CONSULTAS_SITIO, type BaseDatos } from './consultas';
import { esIndexable } from './indexacion';
import { nombreMostrado } from './nombre';
import type { EntradaSitemap } from '../seo/sitemaps';
import { rutaFicha } from '../seo/urls';

interface FilaFicha {
  permiso: string;
  cve_mun: string | null;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  estado_slug: string;
  municipio_slug: string;
  cambio: string | null;
}

/** Fichas indexables de un estado. `cambio` es nulo cuando no tiene ningún precio vigente. */
export async function leerFichasSitemap(db: BaseDatos, ent: string): Promise<EntradaSitemap[]> {
  const { results } = await db.prepare(CONSULTAS_SITIO.sitemapFichas).bind(ent).all<FilaFicha>();
  // La ficha resuelve un permiso repetido a su primera estación: las otras harían 301.
  const primeras = new Map<string, FilaFicha>();
  for (const f of results) if (!primeras.has(f.permiso)) primeras.set(f.permiso, f);
  return [...primeras.values()]
    .filter((f) =>
      esIndexable({ precioVigente: f.cambio !== null, cveMun: f.cve_mun, calle: f.calle }),
    )
    .map((f) => ({
      ruta: rutaFicha({
        estado: f.estado_slug,
        municipio: f.municipio_slug,
        nombre: nombreMostrado({
          tipoVial: f.tipo_vial,
          calle: f.calle,
          numero: f.numero,
          permiso: f.permiso,
        }),
        permiso: f.permiso,
      }),
      cambio: f.cambio,
    }));
}

/** Estados y municipios con estaciones activas, cada uno con su último cambio de precio. */
export async function leerGeografiaSitemap(db: BaseDatos): Promise<EntradaSitemap[]> {
  const { results } = await db
    .prepare(CONSULTAS_SITIO.sitemapGeografia)
    .all<{ estado_slug: string; municipio_slug: string; cambio: string | null }>();
  const estados = new Map<string, { cambio: string | null; municipios: EntradaSitemap[] }>();
  for (const f of results) {
    const e = estados.get(f.estado_slug) ?? { cambio: null, municipios: [] };
    if (f.cambio && (!e.cambio || f.cambio > e.cambio)) e.cambio = f.cambio;
    e.municipios.push({
      ruta: `/gasolineras/${f.estado_slug}/${f.municipio_slug}/`,
      cambio: f.cambio,
    });
    estados.set(f.estado_slug, e);
  }
  return [...estados].flatMap(([slug, e]) => [
    { ruta: `/gasolineras/${slug}/`, cambio: e.cambio },
    ...e.municipios,
  ]);
}
