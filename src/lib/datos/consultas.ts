// Consultas de las páginas de datos (T-013: RF-004, RF-005). Leen solo las vistas
// `estaciones_publicas` y `estaciones_ubicacion`, los precios, los periodos y el catálogo
// geográfico, nunca datos del permisionario (RN-03; guarda en tests/unidad/rn03-sitio.test.ts).
// Con los índices de la 0005 (ADR-14) cada consulta lee un municipio, un estado o una franja de
// latitud, no la tabla entera.
//
// Precio vigente: `ausente_desde IS NULL` (skill datos-cne, regla 7). Un precio FUERA_DE_RANGO se
// muestra con su aviso (RN-02) pero no cuenta en promedios, posición, mínimo ni orden (decisión de
// Sergio, 2026-12-17).
import { FRONTERA, type MunicipioPromedio } from '../guias';
import parametros from '../../../config/parametros.json';
import { tienePunto, type Medianas, type Mediana } from '../banderas';
import { distanciaM } from '../cerca/zonas';
import type { PuntoDiario } from '../grafica';
import type { FilaSemana } from '../semana';

/** El país y las 32 claves del INEGI, para buscar los agregados por su llave. */
const CLAVES_SEMANA = ['MX', ...Array.from({ length: 32 }, (_, i) => `${i + 1}`.padStart(2, '0'))]
  .map((c) => `'${c}'`)
  .join(', ');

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
  estado_slug: string | null;
  municipio_slug: string | null;
  regular: number | null;
  regular_banderas: string | null;
  dir_edicion: string | null;
  /** Banderas de la estación (PREMIUM_MENOR_REGULAR y las de ubicación). */
  estacion_banderas: string;
  /** Clave INEGI de su municipio, para su mediana. */
  cvegeo: string | null;
  distancia_m: number;
}

/** La última vez que la ingesta no publicó un combustible de la estación, y por qué. */
export interface Cuarentena {
  producto: Producto;
  fecha: string;
  motivo: string;
  /** Los textos de la CNE, separados por `|`. */
  valores: string;
}

export interface Ficha {
  estacion: EstacionFicha;
  estado: Lugar | null;
  municipio: Lugar | null;
  precios: PrecioFicha[];
  promedios: {
    municipio: Partial<Record<Producto, number>>;
    /** Estaciones que entran al promedio municipal, por producto. */
    municipioN: Partial<Record<Producto, number>>;
    estado: Partial<Record<Producto, number>>;
    estadoN: Partial<Record<Producto, number>>;
  };
  posicion: { lugar: number; total: number } | null;
  cercanas: Cercana[];
  /** Medianas del municipio propio y de los de las cercanas, por clave INEGI. */
  medianas: Record<string, Medianas>;
  historial: { producto: Producto; desde: string; hasta: string; centavos: number }[];
  cuarentena: Cuarentena[];
}

// Condiciones reutilizadas. `p` es el alias de precios_actuales en cada consulta.
const VIGENTE = 'p.ausente_desde IS NULL';
const VALIDO = `${VIGENTE} AND instr(',' || p.banderas || ',', ',FUERA_DE_RANGO,') = 0`;

/** SQL de las páginas, exportado para que las pruebas revisen su plan de consulta. */
export const CONSULTAS_SITIO = {
  // ingestas tiene una fila por día (unas 365 al año); la fecha del dato es la última cargada.
  fechaDato: `SELECT fecha_cne AS fecha FROM ingestas WHERE estado = 'cargada'
    ORDER BY fecha_cne DESC LIMIT 1`,
  estacion: `
SELECT e.place_id, e.permiso, e.lat, e.lon, e.cve_ent, e.cve_mun, e.baja, e.banderas,
       e.tipo_vial, e.calle, e.numero, e.tipo_asent, e.colonia, e.cp, e.dir_edicion,
       en.nombre AS ent_nombre, en.slug AS ent_slug, m.nombre AS mun_nombre, m.slug AS mun_slug
FROM estaciones_publicas e
LEFT JOIN entidades en ON en.cve_ent = e.cve_ent
LEFT JOIN municipios m ON m.cvegeo = e.cve_ent || e.cve_mun
WHERE lower(replace(e.permiso, '/', '-')) = ?1
ORDER BY e.baja IS NOT NULL, e.place_id
LIMIT 1`,

  precios: `
SELECT p.producto, p.centavos, p.desde, p.banderas FROM precios_actuales p
WHERE p.place_id = ?1 AND ${VIGENTE} ORDER BY p.producto`,

  // Con MAX, SQLite toma `motivo` y `valores` de esa misma fila.
  cuarentena: `
SELECT q.producto, MAX(q.fecha_cne) AS fecha, q.motivo, q.valores FROM cuarentena q
WHERE q.place_id = ?1 GROUP BY q.producto`,

  promedioMunicipio: `
SELECT p.producto, CAST(ROUND(AVG(p.centavos)) AS INTEGER) AS centavos, COUNT(*) AS n
FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
WHERE e.cve_ent = ?1 AND e.cve_mun = ?2 AND e.baja IS NULL AND ${VALIDO}
GROUP BY p.producto`,

  promedioEstado: `
SELECT p.producto, CAST(ROUND(AVG(p.centavos)) AS INTEGER) AS centavos, COUNT(*) AS n
FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
WHERE e.cve_ent = ?1 AND e.baja IS NULL AND ${VALIDO}
GROUP BY p.producto`,

  // Lugar de la regular propia entre las válidas del municipio; null si la propia no es válida.
  posicion: `
SELECT SUM(p.centavos < propia.centavos) + 1 AS lugar, COUNT(*) AS total
FROM (SELECT p.centavos FROM precios_actuales p
      WHERE p.place_id = ?3 AND p.producto = 'regular' AND ${VALIDO}) AS propia
JOIN estaciones_ubicacion e ON e.cve_ent = ?1 AND e.cve_mun = ?2 AND e.baja IS NULL
JOIN precios_actuales p ON p.place_id = e.place_id AND p.producto = 'regular' AND ${VALIDO}`,

  // Caja alrededor del punto; ?9 corrige la longitud por el coseno de la latitud. Una con
  // SIN_UBICACION queda fuera: su punto es viejo y la distancia sería falsa (RF-003).
  cercanas: `
SELECT e.place_id, e.permiso, e.tipo_vial, e.calle, e.numero, e.lat, e.lon, e.dir_edicion,
       e.banderas AS estacion_banderas, en.slug AS estado_slug, m.slug AS municipio_slug,
       e.cve_ent || e.cve_mun AS cvegeo, p.centavos AS regular, p.banderas AS regular_banderas
FROM estaciones_publicas e
LEFT JOIN entidades en ON en.cve_ent = e.cve_ent
LEFT JOIN municipios m ON m.cvegeo = e.cve_ent || e.cve_mun
LEFT JOIN precios_actuales p ON p.place_id = e.place_id AND p.producto = 'regular' AND ${VIGENTE}
WHERE e.lat BETWEEN ?1 AND ?2 AND e.lon BETWEEN ?3 AND ?4
  AND e.baja IS NULL AND e.place_id <> ?5
  AND instr(',' || e.banderas || ',', ',SIN_UBICACION,') = 0
ORDER BY (e.lat - ?6) * (e.lat - ?6) + (e.lon - ?7) * (e.lon - ?7) * ?9 * ?9
LIMIT ?8`,

  // Por producto, los periodos más recientes (skill datos-cne, reglas 4 y 7): los cerrados, sin
  // los que terminan después del inicio del vigente (corrida cortada), más el tramo de un producto
  // que dejó de venir, `[desde, ausente_desde)`, que solo vive en precios_actuales hasta que
  // regresa. Uno retirado el mismo día que empezó (`ausente_desde = desde`) no cuenta.
  historial: `
SELECT producto, desde, hasta, centavos FROM (
  SELECT producto, desde, hasta, centavos,
         ROW_NUMBER() OVER (PARTITION BY producto ORDER BY desde DESC) AS n
  FROM (
    SELECT pp.producto, pp.desde, pp.hasta, pp.centavos
    FROM periodos_precio pp
    LEFT JOIN precios_actuales v ON v.place_id = pp.place_id AND v.producto = pp.producto
    WHERE pp.place_id = ?1 AND (v.desde IS NULL OR pp.hasta <= v.desde)
    UNION ALL
    SELECT a.producto, a.desde, a.ausente_desde, a.centavos
    FROM precios_actuales a
    WHERE a.place_id = ?1 AND a.ausente_desde > a.desde
  )
)
WHERE n <= ?2
ORDER BY producto DESC, desde DESC`,

  lugarMunicipio: `
SELECT en.cve_ent, en.nombre AS ent_nombre, en.slug AS ent_slug,
       m.cve_mun, m.nombre AS mun_nombre, m.slug AS mun_slug
FROM entidades en JOIN municipios m ON m.cve_ent = en.cve_ent
WHERE en.slug = ?1 AND m.slug = ?2`,

  // Las válidas primero, de la regular más barata a la más cara; sin precio o FUERA_DE_RANGO al final.
  estacionesMunicipio: `
SELECT e.place_id, e.permiso, e.lat, e.lon, e.tipo_vial, e.calle, e.numero, e.tipo_asent, e.colonia,
       e.dir_edicion, e.banderas AS estacion_banderas, p.centavos AS regular, p.banderas AS regular_banderas,
       pp.centavos AS premium, pp.banderas AS premium_banderas,
       pd.centavos AS diesel, pd.banderas AS diesel_banderas
FROM estaciones_publicas e
LEFT JOIN precios_actuales p
  ON p.place_id = e.place_id AND p.producto = 'regular' AND ${VIGENTE}
LEFT JOIN precios_actuales pp
  ON pp.place_id = e.place_id AND pp.producto = 'premium' AND pp.ausente_desde IS NULL
LEFT JOIN precios_actuales pd
  ON pd.place_id = e.place_id AND pd.producto = 'diesel' AND pd.ausente_desde IS NULL
WHERE e.cve_ent = ?1 AND e.cve_mun = ?2 AND e.baja IS NULL
ORDER BY (p.centavos IS NULL OR instr(',' || p.banderas || ',', ',FUERA_DE_RANGO,') > 0),
         p.centavos, e.place_id`,

  // Los precios que cambiaron en la fecha del dato, con el que valía hasta ese día (RF-010). Uno que
  // empezó ese día sin periodo anterior sale con `antes` nulo: no hay contra qué comparar. Con `>=`
  // porque a media ingesta el precio ya es del día nuevo y la fila de `ingestas` aún no existe.
  cambiosMunicipio: `
SELECT p.place_id, p.producto,
       (SELECT pp.centavos FROM periodos_precio pp
        WHERE pp.place_id = p.place_id AND pp.producto = p.producto AND pp.hasta = p.desde) AS antes
FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
WHERE e.cve_ent = ?1 AND e.cve_mun = ?2 AND e.baja IS NULL AND ${VIGENTE}
  AND p.desde >= (SELECT MAX(fecha_cne) FROM ingestas WHERE estado = 'cargada')`,

  estado: `SELECT cve_ent, nombre, slug FROM entidades WHERE slug = ?1`,

  // El conteo va como `n_activas` para no nombrar la tabla en el SQL (guarda RN-03).
  // SQLite toma las columnas sueltas de la fila del único MIN: así el mínimo trae las banderas de
  // su propia estación y la página puede poner el aviso (RF-003, RN-02). Las de la estación se
  // leen después por su llave, una por municipio; con un JOIN, SQLite recorre toda la vista.
  municipiosEstado: `
SELECT mun_cve, mun_nombre, mun_slug, n_activas, regular_min, regular_banderas,
       (SELECT x.banderas FROM estaciones_publicas x WHERE x.place_id = min_id) AS estacion_banderas
FROM (
SELECT m.cve_mun AS mun_cve, m.nombre AS mun_nombre, m.slug AS mun_slug,
       COUNT(e.place_id) AS n_activas,
       MIN(CASE WHEN ${VALIDO} THEN p.centavos END) AS regular_min,
       p.banderas AS regular_banderas, p.place_id AS min_id
FROM municipios m
JOIN estaciones_ubicacion e ON e.cve_ent = m.cve_ent AND e.cve_mun = m.cve_mun AND e.baja IS NULL
LEFT JOIN precios_actuales p ON p.place_id = e.place_id AND p.producto = 'regular'
WHERE m.cve_ent = ?1
GROUP BY m.cve_mun, m.nombre, m.slug
)
ORDER BY mun_nombre`,
  // Las 32 entidades por su llave (rango del catálogo del INEGI): el inicio no recorre estaciones.
  entidades: `
SELECT cve_ent, nombre, slug FROM entidades
WHERE cve_ent BETWEEN '01' AND '32'
ORDER BY nombre`,

  // Agregados diarios por su llave primaria (ámbito, clave, producto, fecha). La ventana termina
  // en la fecha del dato, no en hoy; un día con una sola estación (o ninguna) es un hueco:
  // su promedio sería el precio de ella misma.
  tendencia: `
SELECT fecha_cne AS fecha, promedio AS centavos FROM agregados_diarios
WHERE ambito = ?1 AND clave = ?2 AND producto = ?3 AND n >= ?5
  AND fecha_cne > (SELECT date(MAX(fecha_cne), ?4) FROM ingestas WHERE estado = 'cargada')
ORDER BY fecha_cne`,

  // Solo el de la fecha del dato: uno anterior no se muestra como el promedio actual.
  promedioPais: `
SELECT producto, promedio AS centavos, n FROM agregados_diarios
WHERE ambito = 'pais' AND clave = 'MX' AND producto IN ('regular', 'premium', 'diesel')
  AND fecha_cne = (SELECT MAX(fecha_cne) FROM ingestas WHERE estado = 'cargada')
  AND promedio IS NOT NULL`,

  // El promedio nacional del último día con dato hasta una fecha (el cierre de un año).
  promedioPaisHasta: `
SELECT producto, promedio AS centavos, n, fecha_cne AS fecha FROM agregados_diarios
WHERE ambito = 'pais' AND clave = 'MX' AND producto IN ('regular', 'premium', 'diesel')
  AND fecha_cne = (SELECT MAX(fecha_cne) FROM agregados_diarios
    WHERE ambito = 'pais' AND clave = 'MX' AND producto = 'regular' AND fecha_cne <= ?1
      AND promedio IS NOT NULL)
  AND promedio IS NOT NULL`,

  // El promedio de cada estado en la fecha del dato, por su llave (32 claves por 3 productos). Con
  // una sola estación el promedio es ella misma: no cuenta.
  promedioEstados: `
SELECT clave, producto, promedio AS centavos FROM agregados_diarios
WHERE ambito = 'estado' AND clave IN (SELECT cve_ent FROM entidades WHERE cve_ent BETWEEN '01' AND '32')
  AND producto IN ('regular', 'premium', 'diesel')
  AND fecha_cne = (SELECT MAX(fecha_cne) FROM ingestas WHERE estado = 'cargada')
  AND n > 1 AND promedio IS NOT NULL`,

  // El país y cada estado, hoy y hace siete días (o el primer día guardado después de eso). Con una sola
  // estación en cualquiera de los dos días el promedio es ella misma: no cuenta.
  promedioSemana: `
SELECT b.clave, b.producto, a.fecha_cne AS desde, b.fecha_cne AS hasta,
  a.promedio AS antes, b.promedio AS hoy
FROM agregados_diarios b
JOIN agregados_diarios a ON a.ambito = b.ambito AND a.clave = b.clave AND a.producto = b.producto
WHERE b.ambito IN ('pais', 'estado')
  AND b.clave IN (${CLAVES_SEMANA})
  AND b.producto IN ('regular', 'premium', 'diesel')
  AND b.fecha_cne = (SELECT MAX(fecha_cne) FROM ingestas WHERE estado = 'cargada')
  AND a.fecha_cne = (SELECT MIN(fecha_cne) FROM agregados_diarios
    WHERE ambito = 'pais' AND clave = 'MX' AND producto = 'regular' AND promedio IS NOT NULL
      AND fecha_cne >= (SELECT date(MAX(fecha_cne), '-7 days') FROM ingestas WHERE estado = 'cargada'))
  AND a.n > 1 AND b.n > 1 AND a.promedio IS NOT NULL AND b.promedio IS NOT NULL`,

  // Promedio de la regular en las ciudades de la frontera, para su guía. Claves fijas del código.
  promedioFrontera: `
SELECT en.slug AS estado_slug, m.slug, m.nombre, a.promedio AS centavos
FROM municipios m
CROSS JOIN entidades en ON en.cve_ent = m.cve_ent
CROSS JOIN agregados_diarios a ON a.clave = m.cvegeo
WHERE m.cvegeo IN (${FRONTERA.map((c) => `'${c}'`).join(', ')})
  AND a.ambito = 'municipio' AND a.producto = 'regular'
  AND a.fecha_cne = (SELECT MAX(fecha_cne) FROM ingestas WHERE estado = 'cargada')
  AND a.n > 1 AND a.promedio IS NOT NULL
ORDER BY a.promedio, m.nombre`,

  // Sitemaps (T-010): las activas de un estado con su último cambio de precio, por el índice de
  // municipio. Qué se indexa lo decide `esIndexable`, la misma regla de la ficha.
  sitemapFichas: `
SELECT e.permiso, e.cve_mun, e.tipo_vial, e.calle, e.numero,
       en.slug AS estado_slug, m.slug AS municipio_slug,
       (SELECT MAX(p.desde) FROM precios_actuales p
        WHERE p.place_id = e.place_id AND ${VIGENTE}) AS cambio
FROM estaciones_publicas e
JOIN entidades en ON en.cve_ent = e.cve_ent
JOIN municipios m ON m.cvegeo = e.cve_ent || e.cve_mun
WHERE e.cve_ent = ?1 AND e.baja IS NULL
ORDER BY e.place_id`,

  // Estados y municipios con algún precio vigente. Lee las del país por índice, una vez por caché.
  sitemapGeografia: `
SELECT en.slug AS estado_slug, m.slug AS municipio_slug, MAX(p.desde) AS cambio
FROM entidades en
CROSS JOIN municipios m ON m.cve_ent = en.cve_ent
CROSS JOIN estaciones_ubicacion e ON e.cve_ent = m.cve_ent AND e.cve_mun = m.cve_mun AND e.baja IS NULL
CROSS JOIN precios_actuales p ON p.place_id = e.place_id AND ${VIGENTE}
WHERE en.cve_ent BETWEEN '01' AND '32'
GROUP BY en.cve_ent, m.cve_mun
ORDER BY en.slug, m.slug`,

  // Los municipios con gasolineras para el buscador, por la llave de los agregados del día: no
  // recorre estaciones. Uno que solo venda diésel no sale aquí; se llega por la página del estado.
  lugares: `
SELECT m.nombre, m.slug, m.cve_ent, a.n
FROM municipios m CROSS JOIN agregados_diarios a
WHERE m.cve_ent BETWEEN '01' AND '32'
  AND a.ambito = 'municipio' AND a.clave = m.cvegeo AND a.producto = 'regular'
  AND a.fecha_cne = (SELECT MAX(fecha_cne) FROM ingestas WHERE estado = 'cargada')
  AND a.n > 0`,

  // Los códigos postales de cada municipio, para el buscador: solo de estaciones activas.
  codigos: `
SELECT cve_ent, slug, group_concat(cp, ' ') AS codigos FROM (
  SELECT DISTINCT m.cve_ent, m.slug, d.cp
  FROM municipios m
  CROSS JOIN estaciones_ubicacion e ON e.cve_ent = m.cve_ent AND e.cve_mun = m.cve_mun
  CROSS JOIN direcciones d ON d.place_id = e.place_id
  WHERE m.cve_ent BETWEEN '01' AND '32' AND e.baja IS NULL AND d.cp IS NOT NULL
  ORDER BY m.cve_ent, m.slug, d.cp)
GROUP BY cve_ent, slug`,

  // Las activas de una zona de un grado (ADR-16), por el índice de latitud. ?1 y ?2 son su esquina
  // suroeste.
  zona: `
SELECT e.permiso, e.lat, e.lon, e.tipo_vial, e.calle, e.numero, e.tipo_asent, e.colonia,
       e.dir_edicion, e.banderas AS estacion_banderas, e.cve_ent || e.cve_mun AS cvegeo,
       en.slug AS estado_slug, m.slug AS municipio_slug,
       p.centavos AS regular, p.banderas AS regular_banderas,
       pp.centavos AS premium, pp.banderas AS premium_banderas,
       pd.centavos AS diesel, pd.banderas AS diesel_banderas
FROM estaciones_publicas e
LEFT JOIN entidades en ON en.cve_ent = e.cve_ent
LEFT JOIN municipios m ON m.cvegeo = e.cve_ent || e.cve_mun
LEFT JOIN precios_actuales p
  ON p.place_id = e.place_id AND p.producto = 'regular' AND ${VIGENTE}
LEFT JOIN precios_actuales pp
  ON pp.place_id = e.place_id AND pp.producto = 'premium' AND pp.ausente_desde IS NULL
LEFT JOIN precios_actuales pd
  ON pd.place_id = e.place_id AND pd.producto = 'diesel' AND pd.ausente_desde IS NULL
WHERE e.lat >= ?1 AND e.lat < ?1 + 1 AND e.lon >= ?2 AND e.lon < ?2 + 1 AND e.baja IS NULL
ORDER BY e.place_id`,

  // Las activas de una lista de permisos (arreglo JSON con los segmentos de la URL), por el índice de
  // permiso: así se lee una marca (RF-013). Sin estado o municipio no hay ficha que enlazar.
  estacionesMarca: `
SELECT e.permiso, e.tipo_vial, e.calle, e.numero, e.dir_edicion, e.banderas AS estacion_banderas,
       e.cve_ent, e.cve_ent || e.cve_mun AS cvegeo, en.nombre AS estado, en.slug AS estado_slug,
       m.nombre AS municipio, m.slug AS municipio_slug,
       p.centavos AS regular, p.banderas AS regular_banderas,
       pp.centavos AS premium, pp.banderas AS premium_banderas,
       pd.centavos AS diesel, pd.banderas AS diesel_banderas
FROM json_each(?1) j
CROSS JOIN estaciones_publicas e ON lower(replace(e.permiso, '/', '-')) = j.value
JOIN entidades en ON en.cve_ent = e.cve_ent
JOIN municipios m ON m.cvegeo = e.cve_ent || e.cve_mun
LEFT JOIN precios_actuales p
  ON p.place_id = e.place_id AND p.producto = 'regular' AND ${VIGENTE}
LEFT JOIN precios_actuales pp
  ON pp.place_id = e.place_id AND pp.producto = 'premium' AND pp.ausente_desde IS NULL
LEFT JOIN precios_actuales pd
  ON pd.place_id = e.place_id AND pd.producto = 'diesel' AND pd.ausente_desde IS NULL
WHERE e.baja IS NULL`,

  // El promedio de la regular de varias marcas a la vez: pares [permiso, marca] en un arreglo JSON. Cuenta las
  // mismas estaciones que la página de cada marca.
  promedioMarcas: `
SELECT json_extract(j.value, '$[1]') AS marca, CAST(ROUND(AVG(p.centavos)) AS INTEGER) AS centavos,
       COUNT(*) AS n
FROM json_each(?1) j
CROSS JOIN estaciones_ubicacion e
  ON lower(replace(e.permiso, '/', '-')) = json_extract(j.value, '$[0]') AND e.baja IS NULL
JOIN entidades en ON en.cve_ent = e.cve_ent
JOIN municipios m ON m.cvegeo = e.cve_ent || e.cve_mun
CROSS JOIN precios_actuales p ON p.place_id = e.place_id AND p.producto = 'regular' AND ${VALIDO}
GROUP BY 1`,

  // La mediana de varios municipios y combustibles (dos arreglos JSON), del último día con agregados
  // hasta la fecha del dato: si un día faltan, el aviso de precio atípico no desaparece. Una más
  // vieja que TENDENCIA_DIAS ya no sirve para juzgar. Por llave: una fila por municipio y combustible.
  medianas: `
SELECT a.clave, a.producto, a.mediana, a.n
FROM json_each(?1) c CROSS JOIN json_each(?2) q CROSS JOIN agregados_diarios a
WHERE a.ambito = 'municipio' AND a.clave = c.value AND a.producto = q.value
  AND a.fecha_cne = (
    SELECT MAX(x.fecha_cne) FROM agregados_diarios x
    WHERE x.ambito = 'municipio' AND x.clave = c.value AND x.producto = q.value
      AND x.fecha_cne <= (SELECT MAX(fecha_cne) FROM ingestas WHERE estado = 'cargada'))
  AND a.fecha_cne > (SELECT date(MAX(fecha_cne), ?3) FROM ingestas WHERE estado = 'cargada')
  AND a.mediana IS NOT NULL`,
} as const;

const KM_POR_GRADO = 111.32;

const porProducto = (filas: unknown[], campo: 'centavos' | 'n' = 'centavos') =>
  Object.fromEntries(
    (filas as Record<string, unknown>[]).map((f) => [f.producto, Number(f[campo])]),
  ) as Partial<Record<Producto, number>>;

const lugar = (cve: string | null, nombre: unknown, slug: unknown): Lugar | null =>
  cve && typeof nombre === 'string' && typeof slug === 'string' ? { cve, nombre, slug } : null;

type Candidata = Omit<Cercana, 'distancia_m'> & { lat: number; lon: number };

/** Sentencia de cercanas en una caja de `km` de media anchura alrededor del punto. */
function cajaCercanas(db: BaseDatos, id: number, lat: number, lon: number, km: number) {
  const cos = Math.cos((lat * Math.PI) / 180);
  const dLat = km / KM_POR_GRADO;
  const dLon = km / (KM_POR_GRADO * cos);
  return db
    .prepare(CONSULTAS_SITIO.cercanas)
    .bind(
      lat - dLat,
      lat + dLat,
      lon - dLon,
      lon + dLon,
      id,
      lat,
      lon,
      parametros.CERCANAS_CANDIDATAS,
      cos,
    );
}

/** Lo que la ficha necesita para decidir su 301 o su 404, en una sola lectura. */
export type EstacionBase = Pick<Ficha, 'estacion' | 'estado' | 'municipio'>;

/**
 * Estación y catálogo por el segmento de permiso de la URL (`pl-658-exp-es-2015`, sin importar
 * mayúsculas). Si el permiso se repite, gana la activa de menor `place_id`. La página decide con
 * esto el 301 o el 404 antes de leer precios, promedios, cercanas e historial.
 */
export async function leerEstacionFicha(
  db: BaseDatos,
  segmento: string,
): Promise<EstacionBase | null> {
  const fila = await db
    .prepare(CONSULTAS_SITIO.estacion)
    .bind(segmento.trim().toLowerCase())
    .first<
      EstacionFicha & Record<'ent_nombre' | 'ent_slug' | 'mun_nombre' | 'mun_slug', unknown>
    >();
  if (!fila) return null;
  const { ent_nombre, ent_slug, mun_nombre, mun_slug, ...estacion } = fila;
  return {
    estacion,
    estado: lugar(estacion.cve_ent, ent_nombre, ent_slug),
    municipio: lugar(estacion.cve_mun, mun_nombre, mun_slug),
  };
}

/** Ficha completa por el segmento de permiso de la URL. */
export async function leerFicha(db: BaseDatos, segmento: string): Promise<Ficha | null> {
  const base = await leerEstacionFicha(db, segmento);
  return base ? completarFicha(db, base) : null;
}

/** Precios, promedios, posición, cercanas e historial de una estación ya leída. */
export async function completarFicha(db: BaseDatos, base: EstacionBase): Promise<Ficha> {
  const { estacion } = base;
  const { place_id: id, cve_ent: ent, cve_mun: mun } = estacion;
  const n = parametros.ESTACIONES_CERCANAS;
  const cajas = parametros.CERCANAS_CAJAS_KM;
  // Sin un punto que sirva no hay cercanas: la caja va vacía (mínimo mayor que el máximo).
  const punto = tienePunto(estacion) ? { lat: estacion.lat!, lon: estacion.lon! } : null;
  const primera = punto
    ? cajaCercanas(db, id, punto.lat, punto.lon, cajas[0]!)
    : db.prepare(CONSULTAS_SITIO.cercanas).bind(1, 0, 1, 0, id, 0, 0, 0, 1);
  const [precios, promMun, promEdo, posicion, candidatas, historial, cuarentena] = await db.batch([
    db.prepare(CONSULTAS_SITIO.precios).bind(id),
    db.prepare(CONSULTAS_SITIO.promedioMunicipio).bind(ent, mun),
    db.prepare(CONSULTAS_SITIO.promedioEstado).bind(ent),
    db.prepare(CONSULTAS_SITIO.posicion).bind(ent, mun, id),
    primera,
    db.prepare(CONSULTAS_SITIO.historial).bind(id, parametros.HISTORIAL_PERIODOS_POR_PRODUCTO),
    db.prepare(CONSULTAS_SITIO.cuarentena).bind(id),
  ]);

  // Una caja cuadrada de media anchura `km` solo es completa dentro de `km` de radio: lo que
  // queda en las esquinas puede estar más lejos que algo fuera de la caja. Se conservan las que
  // caen en el radio y, si no alcanzan, la caja crece; en la última se aceptan todas.
  let cercanas: Cercana[] = [];
  if (punto) {
    let filas = candidatas!.results as Candidata[];
    for (let i = 0; i < cajas.length; i++) {
      if (i > 0)
        filas = (await cajaCercanas(db, id, punto.lat, punto.lon, cajas[i]!).all<Candidata>())
          .results;
      const conDistancia = filas
        .map(({ lat, lon, ...c }) => ({
          ...c,
          distancia_m: distanciaM(punto.lat, punto.lon, lat, lon),
        }))
        .sort((a, b) => a.distancia_m - b.distancia_m || a.place_id - b.place_id);
      const ultima = i === cajas.length - 1;
      cercanas = ultima
        ? conDistancia
        : conDistancia.filter((c) => c.distancia_m <= cajas[i]! * 1000);
      if (cercanas.length >= n) break;
    }
    cercanas = cercanas.slice(0, n);
  }

  const pos = posicion!.results[0] as { lugar: number | null; total: number } | undefined;
  return {
    ...base,
    precios: precios!.results as PrecioFicha[],
    promedios: {
      municipio: porProducto(promMun!.results),
      municipioN: porProducto(promMun!.results, 'n'),
      estado: porProducto(promEdo!.results),
      estadoN: porProducto(promEdo!.results, 'n'),
    },
    posicion:
      pos && pos.lugar !== null && pos.total > 0 ? { lugar: pos.lugar, total: pos.total } : null,
    cercanas,
    medianas: await leerMedianas(db, [
      ...(ent && mun ? [`${ent}${mun}`] : []),
      ...cercanas.flatMap((c) => c.cvegeo ?? []),
    ]),
    historial: historial!.results as Ficha['historial'],
    cuarentena: cuarentena!.results as Cuarentena[],
  };
}

export interface EstacionLista {
  place_id: number;
  permiso: string;
  lat: number | null;
  lon: number | null;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  tipo_asent: string | null;
  colonia: string | null;
  dir_edicion: string | null;
  estacion_banderas: string;
  regular: number | null;
  regular_banderas: string | null;
  premium: number | null;
  premium_banderas: string | null;
  diesel: number | null;
  diesel_banderas: string | null;
}

export interface PaginaMunicipio {
  estado: Lugar;
  municipio: Lugar;
  estaciones: EstacionLista[];
  medianas: Medianas;
}

/** Municipio por slugs, con sus estaciones activas ordenadas por la regular. */
export async function leerMunicipio(
  db: BaseDatos,
  estadoSlug: string,
  municipioSlug: string,
): Promise<PaginaMunicipio | null> {
  const l = await db
    .prepare(CONSULTAS_SITIO.lugarMunicipio)
    .bind(estadoSlug, municipioSlug)
    .first<
      Record<'cve_ent' | 'ent_nombre' | 'ent_slug' | 'cve_mun' | 'mun_nombre' | 'mun_slug', string>
    >();
  if (!l) return null;
  const cvegeo = `${l.cve_ent}${l.cve_mun}`;
  const [{ results }, medianas] = await Promise.all([
    db.prepare(CONSULTAS_SITIO.estacionesMunicipio).bind(l.cve_ent, l.cve_mun).all<EstacionLista>(),
    leerMedianas(db, [cvegeo]),
  ]);
  return {
    estado: { cve: l.cve_ent, nombre: l.ent_nombre, slug: l.ent_slug },
    municipio: { cve: l.cve_mun, nombre: l.mun_nombre, slug: l.mun_slug },
    estaciones: results,
    medianas: medianas[cvegeo] ?? {},
  };
}

export interface MunicipioResumen extends Lugar {
  estaciones: number;
  regular_min: number | null;
  /** Banderas del precio y de la estación del mínimo; null si no hay mínimo. */
  regular_banderas: string | null;
  estacion_banderas: string | null;
}

export interface PaginaEstado {
  estado: Lugar;
  municipios: MunicipioResumen[];
  /** Promedio estatal por producto, con las mismas reglas que la ficha. */
  promedio: Partial<Record<Producto, number>>;
  /** Estaciones que entran a ese promedio, por producto. */
  promedioN: Partial<Record<Producto, number>>;
  /** Mediana de la regular en sus municipios, por clave INEGI (estado y municipio). */
  medianas: Record<string, Medianas>;
}

/** Estado por slug, con sus municipios que tienen estaciones activas. */
export async function leerEstado(db: BaseDatos, estadoSlug: string): Promise<PaginaEstado | null> {
  const e = await db
    .prepare(CONSULTAS_SITIO.estado)
    .bind(estadoSlug)
    .first<{ cve_ent: string; nombre: string; slug: string }>();
  if (!e) return null;
  const [mun, prom] = await db.batch([
    db.prepare(CONSULTAS_SITIO.municipiosEstado).bind(e.cve_ent),
    db.prepare(CONSULTAS_SITIO.promedioEstado).bind(e.cve_ent),
  ]);
  const results = mun!.results as {
    mun_cve: string;
    mun_nombre: string;
    mun_slug: string;
    n_activas: number;
    regular_min: number | null;
    regular_banderas: string | null;
    estacion_banderas: string | null;
  }[];
  return {
    estado: { cve: e.cve_ent, nombre: e.nombre, slug: e.slug },
    municipios: results.map((m) => ({
      cve: m.mun_cve,
      nombre: m.mun_nombre,
      slug: m.mun_slug,
      estaciones: m.n_activas,
      regular_min: m.regular_min,
      regular_banderas: m.regular_min === null ? null : m.regular_banderas,
      estacion_banderas: m.regular_min === null ? null : m.estacion_banderas,
    })),
    promedio: porProducto(prom!.results),
    promedioN: porProducto(prom!.results, 'n'),
    medianas: await leerMedianas(
      db,
      results.map((m) => `${e.cve_ent}${m.mun_cve}`),
      ['regular'],
    ),
  };
}

/**
 * Fecha del dato de la CNE que muestran las páginas (RN-01): el último día cargado. Un intento
 * `sin-cambio` no cuenta: es el archivo del día anterior porque la CNE aún no publica. Es la misma
 * fecha que usan los agregados (scripts/ingesta/agregados.ts).
 */
export async function leerFechaDato(db: BaseDatos): Promise<string | null> {
  const f = await db.prepare(CONSULTAS_SITIO.fechaDato).first<{ fecha: string | null }>();
  return f?.fecha ?? null;
}

/** Las entidades para el inicio, por nombre. */
export async function leerEntidades(db: BaseDatos): Promise<Lugar[]> {
  const { results } = await db
    .prepare(CONSULTAS_SITIO.entidades)
    .all<{ cve_ent: string; nombre: string; slug: string }>();
  // SQLite ordena por bytes («Michoacán» antes de «México»); el orden de lectura es el del español.
  return results
    .map((e) => ({ cve: e.cve_ent, nombre: e.nombre, slug: e.slug }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es-MX'));
}

/** Promedio diario de un ámbito en los últimos TENDENCIA_DIAS días hasta la fecha del dato. */
export async function leerTendencia(
  db: BaseDatos,
  ambito: 'pais' | 'estado' | 'municipio',
  clave: string,
  producto: Producto,
  /** Estaciones que debe tener el promedio de un día para contar. */
  minimo = 2,
): Promise<PuntoDiario[]> {
  const { results } = await db
    .prepare(CONSULTAS_SITIO.tendencia)
    .bind(ambito, clave, producto, `-${parametros.TENDENCIA_DIAS} days`, minimo)
    .all<PuntoDiario>();
  return results;
}

/**
 * Promedio nacional por producto en la fecha del dato y de cuántas estaciones sale; vacío si aún
 * no hay agregados de ese día.
 */
export async function leerPais(db: BaseDatos): Promise<{
  promedio: Partial<Record<Producto, number>>;
  promedioN: Partial<Record<Producto, number>>;
}> {
  const { results } = await db.prepare(CONSULTAS_SITIO.promedioPais).all();
  return { promedio: porProducto(results), promedioN: porProducto(results, 'n') };
}

/** El promedio nacional del último día con dato hasta `fecha`, y qué día fue. */
export async function leerPaisHasta(
  db: BaseDatos,
  fecha: string,
): Promise<{ fecha: string | null; promedio: Partial<Record<Producto, number>> }> {
  const { results } = await db.prepare(CONSULTAS_SITIO.promedioPaisHasta).bind(fecha).all();
  const dia = (results[0] as { fecha: string } | undefined)?.fecha ?? null;
  return { fecha: dia, promedio: porProducto(results) };
}

/** Solo el promedio nacional por producto. */
export const leerPromedioPais = async (db: BaseDatos) => (await leerPais(db)).promedio;

/** Promedio de cada estado por producto en la fecha del dato, por clave de entidad. */
export async function leerPromedioEstados(
  db: BaseDatos,
): Promise<Record<string, Partial<Record<Producto, number>>>> {
  const { results } = await db
    .prepare(CONSULTAS_SITIO.promedioEstados)
    .all<{ clave: string; producto: Producto; centavos: number }>();
  const por: Record<string, Partial<Record<Producto, number>>> = {};
  for (const r of results) (por[r.clave] ??= {})[r.producto] = r.centavos;
  return por;
}

/** El promedio del país y de los estados, hoy y hace siete días. */
export async function leerSemana(db: BaseDatos): Promise<FilaSemana[]> {
  return (await db.prepare(CONSULTAS_SITIO.promedioSemana).all<FilaSemana>()).results;
}

export async function leerFrontera(db: BaseDatos): Promise<MunicipioPromedio[]> {
  return (await db.prepare(CONSULTAS_SITIO.promedioFrontera).all<MunicipioPromedio>()).results;
}

export interface LugarBuscador {
  nombre: string;
  slug: string;
  cve_ent: string;
  n: number;
}

/** Municipios con estaciones que venden regular, para el buscador. */
export async function leerLugares(db: BaseDatos): Promise<LugarBuscador[]> {
  return (await db.prepare(CONSULTAS_SITIO.lugares).all<LugarBuscador>()).results;
}

export async function leerCodigos(
  db: BaseDatos,
): Promise<{ cve_ent: string; slug: string; codigos: string }[]> {
  return (
    await db
      .prepare(CONSULTAS_SITIO.codigos)
      .all<{ cve_ent: string; slug: string; codigos: string }>()
  ).results;
}

export type EstacionZonaFila = Omit<EstacionLista, 'place_id'> & {
  cvegeo: string | null;
  estado_slug: string | null;
  municipio_slug: string | null;
};

export interface DatosZona {
  fecha: string | null;
  filas: EstacionZonaFila[];
  medianas: Record<string, Medianas>;
}

/** Las estaciones activas de una zona de un grado, por su esquina suroeste (RF-006). */
export async function leerZona(db: BaseDatos, lat: number, lon: number): Promise<DatosZona> {
  const [fecha, { results: filas }] = await Promise.all([
    leerFechaDato(db),
    db.prepare(CONSULTAS_SITIO.zona).bind(lat, lon).all<EstacionZonaFila>(),
  ]);
  const medianas = await leerMedianas(
    db,
    filas.flatMap((f) => f.cvegeo ?? []),
  );
  return { fecha, filas, medianas };
}

export interface EstacionMarca {
  permiso: string;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  dir_edicion: string | null;
  estacion_banderas: string;
  cve_ent: string;
  cvegeo: string;
  estado: string;
  estado_slug: string;
  municipio: string;
  municipio_slug: string;
  regular: number | null;
  regular_banderas: string | null;
  premium: number | null;
  premium_banderas: string | null;
  diesel: number | null;
  diesel_banderas: string | null;
}

/** Las estaciones activas de una lista de permisos (segmentos de la URL). */
export async function leerEstacionesMarca(
  db: BaseDatos,
  permisos: string[],
): Promise<EstacionMarca[]> {
  const { results } = await db
    .prepare(CONSULTAS_SITIO.estacionesMarca)
    .bind(JSON.stringify(permisos))
    .all<EstacionMarca>();
  return results;
}

/** Promedio de la regular de cada marca, por su id. */
export async function leerPromedioMarcas(
  db: BaseDatos,
  marcas: { id: string; permisos: string[] }[],
): Promise<Record<string, { centavos: number; n: number }>> {
  const { results } = await db
    .prepare(CONSULTAS_SITIO.promedioMarcas)
    .bind(JSON.stringify(marcas.flatMap((m) => m.permisos.map((p) => [p, m.id]))))
    .all<{ marca: string; centavos: number; n: number }>();
  return Object.fromEntries(results.map(({ marca, ...p }) => [marca, p]));
}

/** Mediana y número de estaciones por combustible de cada municipio, por clave INEGI. */
export async function leerMedianas(
  db: BaseDatos,
  claves: string[],
  productos: Producto[] = ['regular', 'premium', 'diesel'],
): Promise<Record<string, Medianas>> {
  const por: Record<string, Medianas> = {};
  if (claves.length === 0) return por;
  const { results } = await db
    .prepare(CONSULTAS_SITIO.medianas)
    .bind(
      JSON.stringify([...new Set(claves)]),
      JSON.stringify(productos),
      `-${parametros.TENDENCIA_DIAS} days`,
    )
    .all<{ clave: string; producto: Producto } & Mediana>();
  for (const { clave, producto, mediana, n } of results)
    (por[clave] ??= {})[producto] = { mediana, n };
  return por;
}
