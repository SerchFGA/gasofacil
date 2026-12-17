// Municipio de cada estación y catálogo de estados y municipios (T-008, RF-004, RF-005). Corre
// después de la ingesta: casi todos los días no hay estaciones pendientes y termina leyendo dos
// consultas, sin bajar la capa ni escribir.
//
// Invariante: geo_lat, geo_lon y geo_marco son las coordenadas y el Marco con que se evaluó la
// estación; cve_ent, cve_mun y geo_distancia salen de esa evaluación. Una estación está pendiente
// si sus coordenadas actuales o el Marco vigente son otros; las dadas de baja también cuentan,
// porque su redirección necesita el municipio. Si las coordenadas nuevas no sirven (nulas, (0, 0)
// o fuera de la caja de México), conserva el municipio que tenía: una estación no se muda por un
// dato vacío (decisión de Sergio, 2026-12-16). La bandera SIN_COORDENADAS de la ingesta avisa.
//
// Orden de escritura: catálogo, estaciones y al final la fila de capas_geo. Un corte a la mitad
// nunca deja una estación con un municipio que no está en el catálogo, y sin la fila de capas_geo
// la siguiente corrida no termina temprano: reanuda. Nunca se inserta en estaciones (eso es de la
// ingesta) y nunca se lee ni se imprime la razón social (RN-03).
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { CONSULTAS, PAGINA, type Fila, type Sentencia } from '../ingesta/ingesta.ts';
import { numero, type Parametros } from '../ingesta/parametros.ts';
import { huellaDe, type Capa, type ConfigGeo } from './capa.ts';
import { proyectarLcc } from './lcc.ts';
import { ubicar, type Ubicado } from './municipios.ts';
import { slugsEstados, slugsMunicipios } from './slugs.ts';

/** Lo que la corrida necesita de la base: D1 por REST (`clienteD1`) o SQLite local. */
export interface BaseGeo {
  leer(sql: string, params: SQLInputValue[]): Promise<Fila[]>;
  /** Escribe en orden; devuelve las filas escritas. */
  escribir(sentencias: Sentencia[]): Promise<number>;
}

/** SQLite local: todo en una transacción. */
export function baseSqlite(db: DatabaseSync): BaseGeo {
  return {
    async leer(sql, params) {
      return db.prepare(sql).all(...params) as Fila[];
    },
    async escribir(sentencias) {
      let escritas = 0;
      db.exec('BEGIN');
      try {
        for (const s of sentencias) escritas += Number(db.prepare(s.sql).run(...s.params).changes);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return escritas;
    },
  };
}

export interface UmbralesGeo {
  toleranciaM: number;
  maxSinMunicipioPct: number;
  limiteEscriturasDia: number;
  mexico: { lonMin: number; lonMax: number; latMin: number; latMax: number };
}

export function umbralesGeoDe(params: Parametros): UmbralesGeo {
  return {
    toleranciaM: numero(params, 'TOLERANCIA_MUNICIPIO_M'),
    maxSinMunicipioPct: numero(params, 'MAX_SIN_MUNICIPIO_PCT'),
    limiteEscriturasDia: numero(params, 'LIMITE_ESCRITURAS_DIA'),
    mexico: {
      lonMin: numero(params, 'MEXICO_LON_MIN'),
      lonMax: numero(params, 'MEXICO_LON_MAX'),
      latMin: numero(params, 'MEXICO_LAT_MIN'),
      latMax: numero(params, 'MEXICO_LAT_MAX'),
    },
  };
}

export interface ResumenGeo {
  estado: 'al-dia' | 'asignada' | 'abortada';
  marco: string;
  estaciones: number;
  pendientes: number;
  dentro: number; // dentro de un polígono
  cerca: number; // fuera de todo polígono, a menos de la tolerancia de uno
  sinMunicipio: number; // con coordenadas en México, pero lejos de todo municipio
  sinCoordenadas: number; // nulas, (0, 0) o fuera de la caja de México: conservan su municipio
  catalogo: { entidades: number; municipios: number }; // filas nuevas o con nombre cambiado
  /** Estaciones sin municipio o con coordenadas que no sirven, sobre todas, tras la corrida. */
  sinMunicipioPct: number;
  filasEstimadas: number;
  filasEscritas: number;
  motivos: string[];
}

const TABLAS = ['estaciones', 'entidades', 'municipios', 'capas_geo'];
const COLUMNAS_GEO = ['geo_lat', 'geo_lon', 'geo_distancia', 'geo_marco'];

// Una estación está al día si se evaluó con sus coordenadas actuales y con el Marco vigente.
const AL_DIA = '(geo_marco IS ? AND geo_lat IS lat AND geo_lon IS lon)';
// Coordenadas que sirven: dentro de la caja de México (lon y lat con sus límites).
const UTILES =
  '(lat IS NOT NULL AND lon IS NOT NULL AND lon BETWEEN ? AND ? AND lat BETWEEN ? AND ?)';

export const CONSULTAS_GEO = {
  esquema: `SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name IN (${TABLAS.map(() => '?').join(', ')})`,
  estado: `SELECT (SELECT huella FROM capas_geo WHERE marco = ?) AS huella,
    count(*) AS estaciones,
    coalesce(sum(CASE WHEN ${AL_DIA} THEN 0 ELSE 1 END), 0) AS pendientes,
    coalesce(sum(CASE WHEN ${AL_DIA} AND (cve_mun IS NULL OR NOT ${UTILES}) THEN 1 ELSE 0 END), 0)
      AS sin_ubicar
    FROM estaciones`,
  pendientes: `SELECT place_id, lat, lon FROM estaciones
    WHERE NOT ${AL_DIA} AND place_id > ? ORDER BY place_id LIMIT ?`,
  entidades: 'SELECT cve_ent, nombre, slug FROM entidades',
  municipios: 'SELECT cvegeo, nombre, slug FROM municipios',
} as const;

const CABEZA_ENTIDAD = 'INSERT INTO entidades (cve_ent, nombre, slug) VALUES';
// El slug nunca se actualiza: uno publicado solo cambia con su redirección, a propósito.
const COLA_ENTIDAD = `ON CONFLICT (cve_ent) DO UPDATE SET nombre = excluded.nombre
WHERE entidades.nombre IS NOT excluded.nombre`;
const CABEZA_MUNICIPIO = 'INSERT INTO municipios (cvegeo, cve_ent, cve_mun, nombre, slug) VALUES';
const COLA_MUNICIPIO = `ON CONFLICT (cvegeo) DO UPDATE SET nombre = excluded.nombre
WHERE municipios.nombre IS NOT excluded.nombre`;
// Un UPDATE agrupado (medido en D1 el 2026-12-16: una fila escrita por estación). Las
// coordenadas se copian en SQL; la guarda no pisa una estación que cambió entre la lectura y la
// escritura, y repetir el mismo lote no escribe nada.
// Con `conservar` no nulo (coordenadas que no sirven) el municipio y la distancia se quedan como
// estaban. Se compara con IS NOT NULL y no con = 1: así no depende del tipo con que D1 enlace el
// parámetro. Con un Marco nuevo, ese municipio es el del Marco anterior (el catálogo no borra filas).
const CABEZA_ESTACION =
  'WITH v (place_id, lat, lon, cve_ent, cve_mun, distancia, conservar, marco) AS (VALUES';
const COLA_ESTACION = `) UPDATE estaciones SET
  cve_ent = CASE WHEN v.conservar IS NOT NULL THEN estaciones.cve_ent ELSE v.cve_ent END,
  cve_mun = CASE WHEN v.conservar IS NOT NULL THEN estaciones.cve_mun ELSE v.cve_mun END,
  geo_distancia = CASE WHEN v.conservar IS NOT NULL THEN estaciones.geo_distancia ELSE v.distancia END,
  geo_lat = estaciones.lat, geo_lon = estaciones.lon, geo_marco = v.marco
FROM v WHERE estaciones.place_id = v.place_id AND estaciones.lat IS v.lat AND estaciones.lon IS v.lon
  AND NOT (estaciones.geo_marco IS v.marco AND estaciones.geo_lat IS estaciones.lat
           AND estaciones.geo_lon IS estaciones.lon)`;
const CABEZA_CAPA =
  'INSERT INTO capas_geo (marco, huella, entidades, municipios, cargada_en) VALUES';
const COLA_CAPA = 'ON CONFLICT (marco) DO NOTHING';

function fila(cabeza: string, cola: string, params: SQLInputValue[], filas: number): Sentencia {
  const marcas = params.map(() => '?').join(', ');
  return { sql: `${cabeza} (${marcas}) ${cola}`, params, grupo: { cabeza, cola }, filas };
}

const pct = (n: number, de: number) => (de > 0 ? Number(((100 * n) / de).toFixed(2)) : 0);
const numeroONulo = (v: unknown) => (v === null || v === undefined ? null : Number(v));

async function revisarEsquema(base: BaseGeo) {
  const filas = await base.leer(CONSULTAS_GEO.esquema, TABLAS);
  const sql = new Map(filas.map((f) => [String(f.name), String(f.sql ?? '')]));
  const falta =
    TABLAS.some((t) => !sql.has(t)) ||
    COLUMNAS_GEO.some((c) => !new RegExp(`\\b${c}\\b`).test(sql.get('estaciones') ?? ''));
  if (falta)
    throw new Error(
      'La base no tiene la migración 0003 (entidades, municipios, capas_geo y las columnas geo_* de estaciones). Aplícala antes de correr la geografía.',
    );
}

interface Estado {
  huella: string | null;
  estaciones: number;
  pendientes: number;
  /** Al día y sin municipio o con coordenadas que no sirven. */
  sinUbicar: number;
}

async function leerEstado(base: BaseGeo, marco: string, u: UmbralesGeo): Promise<Estado> {
  const { lonMin, lonMax, latMin, latMax } = u.mexico;
  const [f] = await base.leer(CONSULTAS_GEO.estado, [
    marco,
    marco,
    marco,
    lonMin,
    lonMax,
    latMin,
    latMax,
  ]);
  return {
    huella: f?.huella === null || f?.huella === undefined ? null : String(f.huella),
    estaciones: Number(f?.estaciones ?? 0),
    pendientes: Number(f?.pendientes ?? 0),
    sinUbicar: Number(f?.sin_ubicar ?? 0),
  };
}

async function leerPendientes(base: BaseGeo, marco: string, pagina: number): Promise<Fila[]> {
  const todas: Fila[] = [];
  let desde = -1;
  for (;;) {
    const filas = await base.leer(CONSULTAS_GEO.pendientes, [marco, desde, pagina]);
    todas.push(...filas);
    if (filas.length < pagina) return todas;
    desde = Number(filas[filas.length - 1]!.place_id);
  }
}

/** Filas del catálogo que hay que escribir: las nuevas y las que cambiaron de nombre. */
function planearCatalogo(capa: Capa, entGuardadas: Fila[], munGuardados: Fila[]) {
  const ent = new Map(entGuardadas.map((f) => [String(f.cve_ent), f]));
  const mun = new Map(munGuardados.map((f) => [String(f.cvegeo), f]));
  const slugsEnt = slugsEstados(
    capa.entidades,
    new Map([...ent].map(([k, f]) => [k, String(f.slug)])),
  );
  const slugsMun = slugsMunicipios(
    capa.municipios,
    new Map([...mun].map(([k, f]) => [k, { nombre: String(f.nombre), slug: String(f.slug) }])),
  );
  const sentencias: Sentencia[] = [];
  let entidades = 0;
  let municipios = 0;
  for (const e of capa.entidades) {
    const g = ent.get(e.cveEnt);
    if (g && String(g.nombre) === e.nombre) continue;
    // Nueva: la fila y el índice del UNIQUE de slug. Nombre cambiado: solo la fila.
    sentencias.push(
      fila(CABEZA_ENTIDAD, COLA_ENTIDAD, [e.cveEnt, e.nombre, slugsEnt.get(e.cveEnt)!], g ? 1 : 2),
    );
    entidades++;
  }
  for (const m of [...capa.municipios].sort((a, b) => a.cvegeo.localeCompare(b.cvegeo))) {
    const g = mun.get(m.cvegeo);
    if (g && String(g.nombre) === m.nombre) continue;
    sentencias.push(
      fila(
        CABEZA_MUNICIPIO,
        COLA_MUNICIPIO,
        [m.cvegeo, m.cveEnt, m.cveMun, m.nombre, slugsMun.get(m.cvegeo)!],
        g ? 1 : 2,
      ),
    );
    municipios++;
  }
  return { sentencias, entidades, municipios };
}

export async function correrGeografia(e: {
  base: BaseGeo;
  config: ConfigGeo;
  /** Se llama solo si hay algo que escribir: casi todos los días la capa no se baja. */
  cargarCapa: () => Promise<Capa>;
  umbrales: UmbralesGeo;
  ahora: Date;
  /** Estaciones por lectura (las pruebas la achican para cruzar páginas). */
  pagina?: number;
}): Promise<ResumenGeo> {
  const { base, config, umbrales: u } = e;
  const marco = config.marco;
  const huella = huellaDe(config);
  await revisarEsquema(base);
  const estado = await leerEstado(base, marco, u);
  if (estado.huella !== null && estado.huella !== huella)
    throw new Error(
      `El Marco ${marco} ya se cargó con otra huella: unos archivos distintos van con otro marco, en un PR propio.`,
    );
  const resumen: ResumenGeo = {
    estado: 'al-dia',
    marco,
    estaciones: estado.estaciones,
    pendientes: estado.pendientes,
    dentro: 0,
    cerca: 0,
    sinMunicipio: 0,
    sinCoordenadas: 0,
    catalogo: { entidades: 0, municipios: 0 },
    // Sin pendientes es el valor real de hoy; si hay, se recalcula abajo con lo que quedaría.
    sinMunicipioPct: pct(estado.sinUbicar, estado.estaciones),
    filasEstimadas: 0,
    filasEscritas: 0,
    motivos: [],
  };
  if (estado.huella !== null && estado.pendientes === 0) return resumen;

  const capa = await e.cargarCapa();
  if (capa.marco !== marco || capa.huella !== huella)
    throw new Error('La capa cargada no es la de config/geografia.json.');
  const [pendientes, entGuardadas, munGuardados, [hoy]] = [
    await leerPendientes(base, marco, e.pagina ?? PAGINA),
    await base.leer(CONSULTAS_GEO.entidades, []),
    await base.leer(CONSULTAS_GEO.municipios, []),
    await base.leer(CONSULTAS.escritasHoy, [e.ahora.toISOString().slice(0, 10)]),
  ];
  const catalogo = planearCatalogo(capa, entGuardadas, munGuardados);

  const estaciones: Sentencia[] = [];
  const { lonMin, lonMax, latMin, latMax } = u.mexico;
  for (const f of pendientes) {
    const lat = numeroONulo(f.lat);
    const lon = numeroONulo(f.lon);
    let r: Ubicado | null = null;
    let conservar: 1 | null = null;
    // Fuera de la caja de México (incluye (0, 0) y x e y invertidos) no se proyecta y la
    // estación conserva el municipio que tenía.
    if (
      lat === null ||
      lon === null ||
      lon < lonMin ||
      lon > lonMax ||
      lat < latMin ||
      lat > latMax
    ) {
      resumen.sinCoordenadas++;
      conservar = 1;
    } else {
      const [x, y] = proyectarLcc(lon, lat, capa.prj);
      r = ubicar(capa.indice, x, y, u.toleranciaM);
      if (!r) resumen.sinMunicipio++;
      else if (r.distancia === 0) resumen.dentro++;
      else resumen.cerca++;
    }
    const distancia = r ? Math.round(r.distancia * 100) / 100 : null;
    estaciones.push(
      fila(
        CABEZA_ESTACION,
        COLA_ESTACION,
        [
          Number(f.place_id),
          lat,
          lon,
          r?.cveEnt ?? null,
          r?.cveMun ?? null,
          distancia,
          conservar,
          marco,
        ],
        1,
      ),
    );
  }
  const capaGeo =
    estado.huella === null
      ? [
          fila(
            CABEZA_CAPA,
            COLA_CAPA,
            [marco, huella, capa.entidades.length, capa.municipios.length, e.ahora.toISOString()],
            1,
          ),
        ]
      : [];
  const sentencias = [...catalogo.sentencias, ...estaciones, ...capaGeo];
  resumen.catalogo = { entidades: catalogo.entidades, municipios: catalogo.municipios };
  resumen.filasEstimadas = sentencias.reduce((n, s) => n + s.filas, 0);

  // Compuertas antes de escribir.
  // Un día con x e y invertidas deja casi todas sin coordenadas útiles: se detiene aunque ya no
  // borraría municipios, porque el dato del día está mal.
  const sinUbicar = estado.sinUbicar + resumen.sinMunicipio + resumen.sinCoordenadas;
  resumen.sinMunicipioPct = pct(sinUbicar, estado.estaciones);
  if (resumen.sinMunicipioPct > u.maxSinMunicipioPct)
    resumen.motivos.push(
      `Quedarían ${sinUbicar} de ${estado.estaciones} estaciones sin municipio o sin coordenadas útiles (${resumen.sinMunicipioPct}%); el límite es ${u.maxSinMunicipioPct}%.`,
    );
  const yaHoy = Number(hoy?.n ?? 0);
  if (resumen.filasEstimadas + yaHoy > u.limiteEscriturasDia)
    resumen.motivos.push(
      `La geografía escribiría ${resumen.filasEstimadas} filas y hoy (UTC) la ingesta ya escribió ${yaHoy}; el límite de escrituras es ${u.limiteEscriturasDia}.`,
    );
  if (resumen.motivos.length > 0) return { ...resumen, estado: 'abortada' };

  resumen.filasEscritas = await base.escribir(sentencias);
  const despues = await leerEstado(base, marco, u);
  if (despues.pendientes > 0 || despues.huella !== huella)
    throw new Error(
      `Tras escribir quedan ${despues.pendientes} estaciones pendientes: la siguiente corrida las retoma.`,
    );
  return { ...resumen, estado: 'asignada' };
}
