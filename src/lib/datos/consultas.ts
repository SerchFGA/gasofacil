// Consultas de las páginas de datos (T-013: RF-004, RF-005). Leen solo la vista
// `estaciones_publicas`, los precios, los periodos y el catálogo geográfico, nunca datos del
// permisionario (RN-03; la guarda está en tests/unidad/rn03-sitio.test.ts).
// Con los índices de la 0005 (ADR-14) cada consulta lee filas de un municipio, un estado o una
// franja de latitud, no la tabla entera.
import parametros from '../../../config/parametros.json';

/** Lo que el sitio usa de `env.DB`; `D1Database` lo cumple. */
export interface BaseDatos {
  prepare(sql: string): Sentencia;
  batch(sentencias: Sentencia[]): Promise<{ results: unknown[] }[]>;
}
interface Sentencia {
  bind(...valores: unknown[]): Sentencia;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}

export type Producto = 'regular' | 'premium' | 'diesel';

export interface Lugar {
  cve: string;
  nombre: string;
  slug: string;
}

export interface EstacionFicha {
  place_id: number;
  permiso: string;
  lat: number | null;
  lon: number | null;
  cve_ent: string | null;
  cve_mun: string | null;
  baja: string | null;
  banderas: string;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  tipo_asent: string | null;
  colonia: string | null;
  cp: string | null;
  dir_edicion: string | null;
}

export interface PrecioFicha {
  producto: Producto;
  centavos: number;
  desde: string;
  banderas: string;
}

export interface Cercana {
  place_id: number;
  permiso: string;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  cve_ent: string | null;
  cve_mun: string | null;
  regular: number | null;
  distancia_m: number;
}

export interface Ficha {
  estacion: EstacionFicha;
  estado: Lugar | null;
  municipio: Lugar | null;
  precios: PrecioFicha[];
  promedios: {
    municipio: Partial<Record<Producto, number>>;
    estado: Partial<Record<Producto, number>>;
  };
  posicion: { lugar: number; total: number } | null;
  cercanas: Cercana[];
  historial: { producto: Producto; desde: string; hasta: string; centavos: number }[];
}

/** Candidatas que se piden a D1 antes de ordenar por distancia real. */
const CANDIDATAS_POR_CERCANA = 4;
/** Periodos de historial que se leen por estación (los tres productos). */
const LIMITE_HISTORIAL = 270;

const SQL_ESTACION = `
SELECT e.place_id, e.permiso, e.lat, e.lon, e.cve_ent, e.cve_mun, e.baja, e.banderas,
       e.tipo_vial, e.calle, e.numero, e.tipo_asent, e.colonia, e.cp, e.dir_edicion,
       en.nombre AS ent_nombre, en.slug AS ent_slug, m.nombre AS mun_nombre, m.slug AS mun_slug
FROM estaciones_publicas e
LEFT JOIN entidades en ON en.cve_ent = e.cve_ent
LEFT JOIN municipios m ON m.cvegeo = e.cve_ent || e.cve_mun
WHERE lower(replace(e.permiso, '/', '-')) = ?1
ORDER BY e.baja IS NOT NULL, e.place_id
LIMIT 1`;

const SQL_PRECIOS = `
SELECT producto, centavos, desde, banderas FROM precios_actuales
WHERE place_id = ?1 ORDER BY producto`;

const SQL_PROMEDIO_MUNICIPIO = `
SELECT p.producto, CAST(ROUND(AVG(p.centavos)) AS INTEGER) AS centavos
FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
WHERE e.cve_ent = ?1 AND e.cve_mun = ?2 AND e.baja IS NULL
GROUP BY p.producto`;

const SQL_PROMEDIO_ESTADO = `
SELECT p.producto, CAST(ROUND(AVG(p.centavos)) AS INTEGER) AS centavos
FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
WHERE e.cve_ent = ?1 AND e.baja IS NULL
GROUP BY p.producto`;

const SQL_POSICION = `
SELECT SUM(p.centavos < (SELECT centavos FROM precios_actuales
                          WHERE place_id = ?3 AND producto = 'regular')) + 1 AS lugar,
       COUNT(*) AS total
FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
WHERE e.cve_ent = ?1 AND e.cve_mun = ?2 AND e.baja IS NULL AND p.producto = 'regular'`;

const SQL_CERCANAS = `
SELECT e.place_id, e.permiso, e.tipo_vial, e.calle, e.numero, e.cve_ent, e.cve_mun, e.lat, e.lon,
       p.centavos AS regular
FROM estaciones_publicas e
LEFT JOIN precios_actuales p ON p.place_id = e.place_id AND p.producto = 'regular'
WHERE e.lat BETWEEN ?1 AND ?2 AND e.lon BETWEEN ?3 AND ?4
  AND e.baja IS NULL AND e.place_id <> ?5
ORDER BY (e.lat - ?6) * (e.lat - ?6) + (e.lon - ?7) * (e.lon - ?7)
LIMIT ?8`;

const SQL_HISTORIAL = `
SELECT producto, desde, hasta, centavos FROM periodos_precio
WHERE place_id = ?1 ORDER BY desde DESC, producto LIMIT ?2`;

/** Distancia en metros entre dos puntos (haversine). */
export function distanciaM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371000 * Math.asin(Math.sqrt(a)));
}

const porProducto = (filas: unknown[]) =>
  Object.fromEntries(
    (filas as { producto: Producto; centavos: number }[]).map((f) => [f.producto, f.centavos]),
  ) as Partial<Record<Producto, number>>;

const lugar = (cve: string | null, nombre: unknown, slug: unknown): Lugar | null =>
  cve && typeof nombre === 'string' && typeof slug === 'string' ? { cve, nombre, slug } : null;

const KM_POR_GRADO = 111.32;

type Candidata = Omit<Cercana, 'distancia_m'> & { lat: number; lon: number };

/** Sentencia de cercanas en una caja de `km` de media anchura alrededor del punto. */
function cajaCercanas(db: BaseDatos, id: number, lat: number, lon: number, km: number) {
  const dLat = km / KM_POR_GRADO;
  const dLon = km / (KM_POR_GRADO * Math.cos((lat * Math.PI) / 180));
  return db
    .prepare(SQL_CERCANAS)
    .bind(
      lat - dLat,
      lat + dLat,
      lon - dLon,
      lon + dLon,
      id,
      lat,
      lon,
      parametros.ESTACIONES_CERCANAS * CANDIDATAS_POR_CERCANA,
    );
}

/**
 * Ficha por el segmento de permiso de la URL (`pl-658-exp-es-2015`, sin importar mayúsculas). Si
 * el permiso se repite, gana la activa de menor `place_id`.
 */
export async function leerFicha(db: BaseDatos, segmento: string): Promise<Ficha | null> {
  const fila = await db
    .prepare(SQL_ESTACION)
    .bind(segmento.trim().toLowerCase())
    .first<
      EstacionFicha & Record<'ent_nombre' | 'ent_slug' | 'mun_nombre' | 'mun_slug', unknown>
    >();
  if (!fila) return null;
  const { ent_nombre, ent_slug, mun_nombre, mun_slug, ...estacion } = fila;
  const { place_id: id, cve_ent: ent, cve_mun: mun, lat, lon } = estacion;
  const n = parametros.ESTACIONES_CERCANAS;
  const cajas = parametros.CERCANAS_CAJAS_KM;
  // Sin coordenadas no hay cercanas: la caja va vacía (mínimo mayor que el máximo).
  const primera =
    lat !== null && lon !== null
      ? cajaCercanas(db, id, lat, lon, cajas[0]!)
      : db.prepare(SQL_CERCANAS).bind(1, 0, 1, 0, id, 0, 0, 0);
  const [precios, promMun, promEdo, posicion, candidatas, historial] = await db.batch([
    db.prepare(SQL_PRECIOS).bind(id),
    db.prepare(SQL_PROMEDIO_MUNICIPIO).bind(ent, mun),
    db.prepare(SQL_PROMEDIO_ESTADO).bind(ent),
    db.prepare(SQL_POSICION).bind(ent, mun, id),
    primera,
    db.prepare(SQL_HISTORIAL).bind(id, LIMITE_HISTORIAL),
  ]);
  const pos = posicion!.results[0] as { lugar: number | null; total: number } | undefined;
  // Zonas con pocas estaciones: la caja crece (CERCANAS_CAJAS_KM) hasta juntar `n` o llegar al tope.
  let lista = candidatas!.results as Candidata[];
  for (let i = 1; i < cajas.length && lista.length < n && lat !== null && lon !== null; i++)
    lista = (await cajaCercanas(db, id, lat, lon, cajas[i]!).all<Candidata>()).results;
  const cercanas = lista
    .map(({ lat: la, lon: lo, ...c }) => ({ ...c, distancia_m: distanciaM(lat!, lon!, la, lo) }))
    .sort((a, b) => a.distancia_m - b.distancia_m || a.place_id - b.place_id)
    .slice(0, n);
  return {
    estacion,
    estado: lugar(ent, ent_nombre, ent_slug),
    municipio: lugar(mun, mun_nombre, mun_slug),
    precios: precios!.results as PrecioFicha[],
    promedios: { municipio: porProducto(promMun!.results), estado: porProducto(promEdo!.results) },
    posicion:
      pos && pos.lugar !== null && pos.total > 0 ? { lugar: pos.lugar, total: pos.total } : null,
    cercanas,
    historial: historial!.results as Ficha['historial'],
  };
}

const SQL_LUGAR_MUNICIPIO = `
SELECT en.cve_ent, en.nombre AS ent_nombre, en.slug AS ent_slug,
       m.cve_mun, m.nombre AS mun_nombre, m.slug AS mun_slug
FROM entidades en JOIN municipios m ON m.cve_ent = en.cve_ent
WHERE en.slug = ?1 AND m.slug = ?2`;

const SQL_ESTACIONES_MUNICIPIO = `
SELECT e.place_id, e.permiso, e.tipo_vial, e.calle, e.numero, e.colonia,
       p.centavos AS regular, pp.centavos AS premium, pd.centavos AS diesel
FROM estaciones_publicas e
LEFT JOIN precios_actuales p ON p.place_id = e.place_id AND p.producto = 'regular'
LEFT JOIN precios_actuales pp ON pp.place_id = e.place_id AND pp.producto = 'premium'
LEFT JOIN precios_actuales pd ON pd.place_id = e.place_id AND pd.producto = 'diesel'
WHERE e.cve_ent = ?1 AND e.cve_mun = ?2 AND e.baja IS NULL
ORDER BY p.centavos IS NULL, p.centavos, e.place_id`;

export interface EstacionLista {
  place_id: number;
  permiso: string;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  colonia: string | null;
  regular: number | null;
  premium: number | null;
  diesel: number | null;
}

export interface PaginaMunicipio {
  estado: Lugar;
  municipio: Lugar;
  estaciones: EstacionLista[];
}

/** Municipio por slugs; las activas de la regular más barata a la más cara (sin precio al final). */
export async function leerMunicipio(
  db: BaseDatos,
  estadoSlug: string,
  municipioSlug: string,
): Promise<PaginaMunicipio | null> {
  const l = await db
    .prepare(SQL_LUGAR_MUNICIPIO)
    .bind(estadoSlug, municipioSlug)
    .first<
      Record<'cve_ent' | 'ent_nombre' | 'ent_slug' | 'cve_mun' | 'mun_nombre' | 'mun_slug', string>
    >();
  if (!l) return null;
  const { results } = await db
    .prepare(SQL_ESTACIONES_MUNICIPIO)
    .bind(l.cve_ent, l.cve_mun)
    .all<EstacionLista>();
  return {
    estado: { cve: l.cve_ent, nombre: l.ent_nombre, slug: l.ent_slug },
    municipio: { cve: l.cve_mun, nombre: l.mun_nombre, slug: l.mun_slug },
    estaciones: results,
  };
}

const SQL_ESTADO = `SELECT cve_ent, nombre, slug FROM entidades WHERE slug = ?1`;

// El conteo va como `n_activas` para no nombrar la tabla en el SQL (guarda RN-03).
const SQL_MUNICIPIOS_ESTADO = `
SELECT m.cve_mun, m.nombre, m.slug, COUNT(e.place_id) AS n_activas, MIN(p.centavos) AS regular_min
FROM municipios m
JOIN estaciones_ubicacion e ON e.cve_ent = m.cve_ent AND e.cve_mun = m.cve_mun AND e.baja IS NULL
LEFT JOIN precios_actuales p ON p.place_id = e.place_id AND p.producto = 'regular'
WHERE m.cve_ent = ?1
GROUP BY m.cve_mun, m.nombre, m.slug
ORDER BY m.nombre`;

export interface MunicipioResumen extends Lugar {
  estaciones: number;
  regular_min: number | null;
}

export interface PaginaEstado {
  estado: Lugar;
  municipios: MunicipioResumen[];
}

/** Estado por slug, con sus municipios que tienen estaciones activas. */
export async function leerEstado(db: BaseDatos, estadoSlug: string): Promise<PaginaEstado | null> {
  const e = await db
    .prepare(SQL_ESTADO)
    .bind(estadoSlug)
    .first<{ cve_ent: string; nombre: string; slug: string }>();
  if (!e) return null;
  const { results } = await db.prepare(SQL_MUNICIPIOS_ESTADO).bind(e.cve_ent).all<{
    cve_mun: string;
    nombre: string;
    slug: string;
    n_activas: number;
    regular_min: number | null;
  }>();
  return {
    estado: { cve: e.cve_ent, nombre: e.nombre, slug: e.slug },
    municipios: results.map((m) => ({
      cve: m.cve_mun,
      nombre: m.nombre,
      slug: m.slug,
      estaciones: m.n_activas,
      regular_min: m.regular_min,
    })),
  };
}
