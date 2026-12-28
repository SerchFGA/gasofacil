import { createHash } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { revisarCompuertas } from './compuertas.ts';
import { fusionarPrecios } from './fusionar.ts';
import { parsearPrecios, parsearUbicaciones } from './parsear.ts';
import { PRODUCTOS, type PreciosEstacion, type Producto, type Umbrales } from './tipos.ts';
import { banderasDeEstacion } from './validar.ts';

/**
 * Una escritura. Las que comparten `grupo` son la misma sentencia con otra fila de valores: el
 * adaptador de D1 las junta en un solo INSERT de varias filas, sin cambiar el orden.
 */
export interface Sentencia {
  sql: string;
  params: SQLInputValue[];
  grupo?: { cabeza: string; cola: string };
  /** Filas que escribe en D1 (una tabla con rowid y llave de texto suma su índice). */
  filas: number;
}

/** Periodo de precio abierto, tal como está guardado en `precios_actuales`. */
export interface Vigente {
  centavos: number;
  desde: string;
  banderas: string;
  anterior: number | null;
  ausenteDesde: string | null;
}

export interface EstacionGuardada {
  permiso: string;
  razonSocial: string;
  lat: number | null;
  lon: number | null;
  banderas: string;
  alta: string;
  baja: string | null;
}

export interface IngestaGuardada {
  fechaCne: string;
  estado: string;
  sha256Precios: string;
  sha256Ubicaciones: string;
  estaciones: number;
  ubicaciones: number;
  enCuarentena: number;
  filasEscritas: number;
}

/** Lo que la ingesta necesita saber de la base antes de planear. */
export interface EstadoPrevio {
  /** La fila de `ingestas` de la fecha que se carga, si existe (cargada o sin-cambio). */
  delDia: IngestaGuardada | null;
  /** La última fila `cargada` con fecha anterior a la que se carga: contra ella se compara. */
  ultimaCargada: IngestaGuardada | null;
  /** La fecha más reciente cargada, sea cual sea: no se carga nada anterior. */
  ultimaFechaCargada: string | null;
  /** Filas escritas en D1 en el día UTC de esta corrida (compuerta de escrituras). */
  escritasHoyUtc: number;
  vigentes: Map<number, Partial<Record<Producto, Vigente>>>;
  estaciones: Map<number, EstacionGuardada>;
}

export interface Resumen {
  estado: 'cargada' | 'ya-cargada' | 'sin-cambio' | 'abortada';
  fechaCne: string;
  estaciones: number;
  ubicaciones: number;
  precios: number;
  cambios: number;
  enCuarentena: number;
  filasEstimadas: number;
  motivos: string[];
}

const sha256 = (texto: string) => createHash('sha256').update(texto).digest('hex');
const marcas = (n: number) => Array(n).fill('?').join(', ');

function fila(cabeza: string, cola: string, params: SQLInputValue[], filas = 1): Sentencia {
  return {
    sql: `${cabeza} (${marcas(params.length)}) ${cola}`,
    params,
    grupo: { cabeza, cola },
    filas,
  };
}

// Las condiciones WHERE de los upserts hacen que un reintento no cuente filas escritas en D1:
// sin ellas, un upsert con los mismos valores sí cuenta (medido el 2026-12-16).
/** Índices de `estaciones` (migración 0005): cada uno suma una fila escrita en D1 por alta. */
const INDICES_ESTACIONES = 3;
const CABEZA_ESTACION =
  'INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, banderas, alta, actualizada, baja) VALUES';
const COLA_ESTACION = `ON CONFLICT (place_id) DO UPDATE SET
  permiso = excluded.permiso, razon_social = excluded.razon_social, lat = excluded.lat,
  lon = excluded.lon, banderas = excluded.banderas, actualizada = excluded.actualizada, baja = excluded.baja
WHERE estaciones.permiso IS NOT excluded.permiso OR estaciones.razon_social IS NOT excluded.razon_social
   OR estaciones.lat IS NOT excluded.lat OR estaciones.lon IS NOT excluded.lon
   OR estaciones.banderas IS NOT excluded.banderas OR estaciones.baja IS NOT excluded.baja`;

const CABEZA_PERIODO =
  'INSERT INTO periodos_precio (place_id, producto, desde, hasta, centavos) VALUES';
// Un periodo cerrado por una corrida cortada a la mitad puede quedar con un `hasta` que el
// reintento (con otro archivo) no confirma; el cierre real lo corrige en lugar de descartarse.
const COLA_PERIODO = `ON CONFLICT (place_id, producto, desde) DO UPDATE SET
  hasta = excluded.hasta, centavos = excluded.centavos
WHERE periodos_precio.hasta IS NOT excluded.hasta OR periodos_precio.centavos IS NOT excluded.centavos`;
const COLA_NADA = 'ON CONFLICT DO NOTHING';

const CABEZA_VIGENTE =
  'INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas, centavos_anterior, ausente_desde) VALUES';
const COLA_VIGENTE = `ON CONFLICT (place_id, producto) DO UPDATE SET
  centavos = excluded.centavos, desde = excluded.desde, banderas = excluded.banderas,
  centavos_anterior = excluded.centavos_anterior, ausente_desde = excluded.ausente_desde
WHERE precios_actuales.centavos IS NOT excluded.centavos OR precios_actuales.desde IS NOT excluded.desde
   OR precios_actuales.banderas IS NOT excluded.banderas
   OR precios_actuales.centavos_anterior IS NOT excluded.centavos_anterior
   OR precios_actuales.ausente_desde IS NOT excluded.ausente_desde`;

const CABEZA_CUARENTENA =
  'INSERT INTO cuarentena (place_id, producto, fecha_cne, motivo, valores) VALUES';

const CABEZA_INGESTA =
  'INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada, ubicaciones, filas_escritas, cargada_en) VALUES';
const COLA_INGESTA_CARGADA = `ON CONFLICT (fecha_cne) DO UPDATE SET
  sha256_precios = excluded.sha256_precios, sha256_ubicaciones = excluded.sha256_ubicaciones,
  estado = excluded.estado, estaciones = excluded.estaciones, precios = excluded.precios,
  cambios = excluded.cambios, en_cuarentena = excluded.en_cuarentena, ubicaciones = excluded.ubicaciones,
  filas_escritas = excluded.filas_escritas, cargada_en = excluded.cargada_en`;

const iguales = (a: Vigente | undefined, b: Vigente) =>
  !!a &&
  a.centavos === b.centavos &&
  a.desde === b.desde &&
  a.banderas === b.banderas &&
  a.anterior === b.anterior &&
  a.ausenteDesde === b.ausenteDesde;

export interface EntradaIngesta {
  preciosXml: string;
  ubicacionesXml: string;
  fechaCne: string;
  umbrales: Umbrales;
  ahora: Date;
}

/** Lo que basta leer de `ingestas` para saber si hay que leer y escribir algo más. */
export type Cabecera = Omit<EstadoPrevio, 'vigentes' | 'estaciones'>;

export interface Plan {
  resumen: Resumen;
  sentencias: Sentencia[];
}

/** Los archivos del día, parseados una vez. */
export function prepararDia(entrada: EntradaIngesta) {
  const { preciosXml, ubicacionesXml, fechaCne: hoy, umbrales, ahora } = entrada;
  const shaPrecios = sha256(preciosXml);
  const shaUbicaciones = sha256(ubicacionesXml);
  const { precios, cuarentena } = fusionarPrecios(parsearPrecios(preciosXml));
  const ubicaciones = new Map(parsearUbicaciones(ubicacionesXml).map((u) => [u.placeId, u]));
  const totalPrecios = [...precios.values()].reduce((n, p) => n + Object.keys(p).length, 0);
  const base: Resumen = {
    estado: 'cargada',
    fechaCne: hoy,
    estaciones: precios.size,
    ubicaciones: ubicaciones.size,
    precios: totalPrecios,
    cambios: 0,
    enCuarentena: cuarentena.length,
    filasEstimadas: 0,
    motivos: [],
  };
  const momento = ahora.toISOString();
  return {
    hoy,
    umbrales,
    momento,
    shaPrecios,
    shaUbicaciones,
    precios,
    cuarentena,
    ubicaciones,
    totalPrecios,
    base,
  };
}
export type Dia = ReturnType<typeof prepararDia>;

/**
 * Lo que se decide solo con `ingestas`: fecha hacia atrás, «ya cargada» o «sin cambio». Devuelve
 * null si hay que planear el día completo (y leer los vigentes y las estaciones).
 */
export function decisionTemprana(dia: Dia, previo: Cabecera): Plan | null {
  const {
    hoy,
    momento,
    shaPrecios,
    shaUbicaciones,
    precios,
    cuarentena,
    ubicaciones,
    totalPrecios,
    base,
  } = dia;
  const mismosArchivos = (i: IngestaGuardada | null) =>
    !!i && i.sha256Precios === shaPrecios && i.sha256Ubicaciones === shaUbicaciones;

  // 1. Nunca hacia atrás: los periodos se calculan contra el estado más reciente.
  if (previo.ultimaFechaCargada !== null && hoy < previo.ultimaFechaCargada) {
    return {
      resumen: {
        ...base,
        estado: 'abortada',
        motivos: [
          `La fecha ${hoy} es anterior a la última cargada (${previo.ultimaFechaCargada}); reprocesar un día viejo es otra tarea.`,
        ],
      },
      sentencias: [],
    };
  }
  // 2. El mismo archivo de hoy ya está cargado.
  if (previo.delDia?.estado === 'cargada' && mismosArchivos(previo.delDia)) {
    return { resumen: { ...base, estado: 'ya-cargada' }, sentencias: [] };
  }
  // 3. Es el archivo del último día cargado: la CNE aún no publica. Nunca pisa lo de hoy.
  if (mismosArchivos(previo.ultimaCargada)) {
    const sentencias = previo.delDia
      ? []
      : [
          fila(
            CABEZA_INGESTA,
            'ON CONFLICT (fecha_cne) DO NOTHING',
            [
              hoy,
              shaPrecios,
              shaUbicaciones,
              'sin-cambio',
              precios.size,
              totalPrecios,
              0,
              cuarentena.length,
              momento,
              ubicaciones.size,
              0,
              null,
            ],
            2,
          ),
        ];
    return {
      resumen: { ...base, estado: 'sin-cambio', filasEstimadas: sentencias.length * 2 },
      sentencias,
    };
  }
  return null;
}

/**
 * Núcleo puro de la ingesta: con los archivos del día y el estado previo, decide qué escribir.
 * El historial va por periodos (decisión de Sergio, 2026-12-16): `precios_actuales` es el periodo
 * abierto y `periodos_precio` recibe el periodo [desde, hasta) cuando se cierra. Los cierres van
 * antes que los vigentes y la fila de `ingestas` al final.
 */
export function planificarIngesta(entrada: EntradaIngesta, previo: EstadoPrevio): Plan {
  const dia = prepararDia(entrada);
  return decisionTemprana(dia, previo) ?? planificarDia(dia, previo);
}

/** El plan completo de un día que sí se carga (tras `decisionTemprana`). */
export function planificarDia(dia: Dia, previo: EstadoPrevio): Plan {
  const {
    hoy,
    umbrales,
    momento,
    shaPrecios,
    shaUbicaciones,
    precios,
    cuarentena,
    ubicaciones,
    totalPrecios,
    base,
  } = dia;

  // 4. El plan del día.
  const periodos: Sentencia[] = [];
  const vigentes: Sentencia[] = [];
  const estaciones: Sentencia[] = [];
  let cambios = 0;

  const banderasEstacion = (id: number) =>
    banderasDeEstacion(
      { precios: precios.get(id) ?? {}, ubicacion: ubicaciones.get(id), anteriores: {} },
      umbrales,
    ).estacion;

  const ids = new Set([...precios.keys(), ...previo.vigentes.keys()]);
  for (const id of [...ids].sort((a, b) => a - b)) {
    const hoyEst: PreciosEstacion = precios.get(id) ?? {};
    const antes = previo.vigentes.get(id) ?? {};
    const deEstacion = banderasEstacion(id);
    for (const producto of PRODUCTOS) {
      const p = hoyEst[producto];
      const v = antes[producto];
      let nuevo: Vigente | undefined;
      if (p !== undefined) {
        // Una ausencia marcada hoy mismo (corrida anterior del día) no es hueco: se deshace.
        const ausente = v?.ausenteDesde && v.ausenteDesde !== hoy ? v.ausenteDesde : null;
        if (!v) {
          nuevo = { centavos: p, desde: hoy, banderas: '', anterior: null, ausenteDesde: null };
          cambios++;
        } else if (ausente) {
          if (v.desde < ausente) periodos.push(periodo(id, producto, v.desde, ausente, v.centavos));
          nuevo = {
            centavos: p,
            desde: hoy,
            banderas: '',
            anterior: v.centavos,
            ausenteDesde: null,
          };
          cambios++;
        } else if (p === v.centavos) {
          nuevo = { ...v, ausenteDesde: null };
        } else if (v.desde === hoy) {
          // Corrección del mismo día: se pisa en sitio, sin periodo de cero días.
          nuevo = { ...v, centavos: p, ausenteDesde: null };
          cambios++;
        } else {
          periodos.push(periodo(id, producto, v.desde, hoy, v.centavos));
          nuevo = {
            centavos: p,
            desde: hoy,
            banderas: '',
            anterior: v.centavos,
            ausenteDesde: null,
          };
          cambios++;
        }
        const deProducto =
          banderasDeEstacion(
            {
              precios: { [producto]: nuevo.centavos },
              ubicacion: ubicaciones.get(id),
              anteriores: nuevo.anterior === null ? {} : { [producto]: nuevo.anterior },
            },
            umbrales,
          ).producto[producto] ?? [];
        nuevo.banderas = [...deEstacion, ...deProducto].join(',');
      } else if (v && !v.ausenteDesde) {
        // No vino hoy (sin precio, en cuarentena o sin estación): el precio deja de ser vigente.
        nuevo = { ...v, ausenteDesde: hoy };
      }
      if (nuevo && !iguales(v, nuevo)) {
        vigentes.push(
          fila(CABEZA_VIGENTE, COLA_VIGENTE, [
            id,
            producto,
            nuevo.centavos,
            nuevo.desde,
            nuevo.banderas,
            nuevo.anterior,
            nuevo.ausenteDesde,
          ]),
        );
      }
    }
  }

  // Filas que D1 cuenta por estación: la de la tabla más una por cada índice de la 0005 que
  // cambia (permiso, municipio y lat+lon en un alta; la ingesta nunca cambia el municipio).
  const filasDeEstacion = (g: EstacionGuardada | undefined, e: EstacionGuardada) =>
    g
      ? 1 + Number(g.permiso !== e.permiso) + Number(g.lat !== e.lat || g.lon !== e.lon)
      : 1 + INDICES_ESTACIONES;
  // Estaciones: solo altas, cambios, bajas y regresos.
  const emitirEstacion = (id: number, g: EstacionGuardada | undefined, e: EstacionGuardada) =>
    estaciones.push(
      fila(
        CABEZA_ESTACION,
        COLA_ESTACION,
        [id, e.permiso, e.razonSocial, e.lat, e.lon, e.banderas, e.alta, momento, e.baja],
        filasDeEstacion(g, e),
      ),
    );
  const cambio = (a: EstacionGuardada, b: EstacionGuardada) =>
    a.permiso !== b.permiso ||
    a.razonSocial !== b.razonSocial ||
    a.lat !== b.lat ||
    a.lon !== b.lon ||
    a.banderas !== b.banderas ||
    a.baja !== b.baja;
  for (const [id, u] of [...ubicaciones].sort((a, b) => a[0] - b[0])) {
    const g = previo.estaciones.get(id);
    const e: EstacionGuardada = {
      permiso: u.permiso,
      razonSocial: u.razonSocial,
      lat: u.lat,
      lon: u.lon,
      banderas: banderasEstacion(id).join(','),
      alta: g?.alta ?? momento,
      baja: null,
    };
    if (!g || cambio(g, e)) emitirEstacion(id, g, e);
  }
  for (const [id, g] of [...previo.estaciones].sort((a, b) => a[0] - b[0])) {
    if (ubicaciones.has(id)) continue;
    // Solo se da de baja si falta en los dos archivos; si sigue con precio, falta su ubicación.
    const e: EstacionGuardada = precios.has(id)
      ? { ...g, banderas: banderasEstacion(id).join(','), baja: null }
      : { ...g, baja: g.baja ?? hoy };
    if (cambio(g, e)) emitirEstacion(id, g, e);
  }

  // En una corrección del día, la cuarentena del archivo anterior se reemplaza por la de este.
  const limpiarCuarentena: Sentencia[] =
    previo.delDia?.estado === 'cargada'
      ? [
          {
            sql: 'DELETE FROM cuarentena WHERE fecha_cne = ?',
            params: [hoy],
            filas: previo.delDia.enCuarentena,
          },
        ]
      : [];
  const enCuarentena = cuarentena.map((q) =>
    fila(CABEZA_CUARENTENA, COLA_NADA, [q.placeId, q.producto, hoy, q.motivo, q.valores.join('|')]),
  );

  const cuerpo = [...estaciones, ...periodos, ...vigentes, ...limpiarCuarentena, ...enCuarentena];
  const filasEstimadas = cuerpo.reduce((n, s) => n + s.filas, 0) + 2;
  const compuertas = revisarCompuertas(
    {
      estaciones: precios.size,
      anteriores: previo.ultimaCargada?.estaciones ?? null,
      precios: totalPrecios,
      enCuarentena: cuarentena.length,
      ubicaciones: ubicaciones.size,
      ubicacionesAnteriores: previo.ultimaCargada?.ubicaciones ?? null,
      escrituras: { estimadas: filasEstimadas, yaHoy: previo.escritasHoyUtc },
    },
    umbrales,
  );
  if (!compuertas.ok) {
    return {
      resumen: { ...base, estado: 'abortada', filasEstimadas, motivos: compuertas.motivos },
      sentencias: [],
    };
  }

  const resumen: Resumen = { ...base, cambios, filasEstimadas };
  // La fila de ingestas va al final: si la corrida se corta, la fecha no queda como cargada.
  const ingesta = fila(
    CABEZA_INGESTA,
    COLA_INGESTA_CARGADA,
    [
      hoy,
      shaPrecios,
      shaUbicaciones,
      'cargada',
      resumen.estaciones,
      resumen.precios,
      cambios,
      resumen.enCuarentena,
      momento,
      resumen.ubicaciones,
      (previo.delDia?.filasEscritas ?? 0) + filasEstimadas,
      momento,
    ],
    2,
  );
  return { resumen, sentencias: [...cuerpo, ingesta] };
}

function periodo(id: number, producto: Producto, desde: string, hasta: string, centavos: number) {
  return fila(CABEZA_PERIODO, COLA_PERIODO, [id, producto, desde, hasta, centavos]);
}

// Lectura del estado previo: las mismas consultas para SQLite local y para D1.

export type Fila = Record<string, unknown>;

export const CONSULTAS = {
  delDia: 'SELECT * FROM ingestas WHERE fecha_cne = ?',
  ultimaCargada:
    "SELECT * FROM ingestas WHERE estado = 'cargada' AND fecha_cne < ? ORDER BY fecha_cne DESC LIMIT 1",
  ultimaFecha: "SELECT max(fecha_cne) AS fecha FROM ingestas WHERE estado = 'cargada'",
  escritasHoy:
    'SELECT coalesce(sum(filas_escritas), 0) AS n FROM ingestas WHERE substr(cargada_en, 1, 10) = ?',
  // Paginadas por llave: OFFSET haría crecer las filas leídas en D1.
  vigentes: `SELECT place_id, producto, centavos, desde, banderas, centavos_anterior, ausente_desde
    FROM precios_actuales WHERE (place_id, producto) > (?, ?) ORDER BY place_id, producto LIMIT ?`,
  estaciones: `SELECT place_id, permiso, razon_social, lat, lon, banderas, alta, baja
    FROM estaciones WHERE place_id > ? ORDER BY place_id LIMIT ?`,
} as const;

export const PAGINA = 10_000;

const aIngesta = (f: Fila | undefined): IngestaGuardada | null =>
  f
    ? {
        fechaCne: String(f.fecha_cne),
        estado: String(f.estado),
        sha256Precios: String(f.sha256_precios),
        sha256Ubicaciones: String(f.sha256_ubicaciones),
        estaciones: Number(f.estaciones),
        ubicaciones: Number(f.ubicaciones),
        enCuarentena: Number(f.en_cuarentena),
        filasEscritas: Number(f.filas_escritas),
      }
    : null;
const textoONulo = (v: unknown) => (v === null || v === undefined ? null : String(v));
const numeroONulo = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Arma el estado previo a partir de las filas que devolvieron las consultas. */
export function armarEstadoPrevio(r: {
  delDia: Fila | undefined;
  ultimaCargada: Fila | undefined;
  ultimaFecha: Fila | undefined;
  escritasHoy: Fila | undefined;
  vigentes: Fila[];
  estaciones: Fila[];
}): EstadoPrevio {
  const vigentes = new Map<number, Partial<Record<Producto, Vigente>>>();
  for (const f of r.vigentes) {
    const id = Number(f.place_id);
    const p = vigentes.get(id) ?? {};
    p[f.producto as Producto] = {
      centavos: Number(f.centavos),
      desde: String(f.desde),
      banderas: String(f.banderas ?? ''),
      anterior: numeroONulo(f.centavos_anterior),
      ausenteDesde: textoONulo(f.ausente_desde),
    };
    vigentes.set(id, p);
  }
  const estaciones = new Map<number, EstacionGuardada>();
  for (const f of r.estaciones) {
    estaciones.set(Number(f.place_id), {
      permiso: String(f.permiso),
      razonSocial: String(f.razon_social),
      lat: numeroONulo(f.lat),
      lon: numeroONulo(f.lon),
      banderas: String(f.banderas ?? ''),
      alta: String(f.alta),
      baja: textoONulo(f.baja),
    });
  }
  return {
    delDia: aIngesta(r.delDia),
    ultimaCargada: aIngesta(r.ultimaCargada),
    ultimaFechaCargada: textoONulo(r.ultimaFecha?.fecha),
    escritasHoyUtc: Number(r.escritasHoy?.n ?? 0),
    vigentes,
    estaciones,
  };
}

/** Lee el estado previo de una base SQLite local (síncrono: node:sqlite). */
export function leerEstadoPrevio(db: DatabaseSync, fechaCne: string, ahora: Date): EstadoPrevio {
  const una = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as Fila | undefined;
  return armarEstadoPrevio({
    delDia: una(CONSULTAS.delDia, fechaCne),
    ultimaCargada: una(CONSULTAS.ultimaCargada, fechaCne),
    ultimaFecha: una(CONSULTAS.ultimaFecha),
    escritasHoy: una(CONSULTAS.escritasHoy, ahora.toISOString().slice(0, 10)),
    vigentes: db.prepare(CONSULTAS.vigentes).all(-1, '', -1) as Fila[],
    estaciones: db.prepare(CONSULTAS.estaciones).all(-1, -1) as Fila[],
  });
}

/** Ingesta completa contra SQLite local: lee el estado, planea y escribe todo o nada. */
export function correrIngesta(entrada: {
  db: DatabaseSync;
  preciosXml: string;
  ubicacionesXml: string;
  fechaCne: string;
  umbrales: Umbrales;
  ahora: Date;
}): Resumen {
  const { db, ...resto } = entrada;
  const previo = leerEstadoPrevio(db, resto.fechaCne, resto.ahora);
  const { resumen, sentencias } = planificarIngesta(resto, previo);
  if (sentencias.length === 0) return resumen;
  let escritas = 0;
  db.exec('BEGIN');
  try {
    for (const s of sentencias) escritas += Number(db.prepare(s.sql).run(...s.params).changes);
    if (resumen.estado === 'cargada') registrarEscritas(db, resto.fechaCne, previo, escritas);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return resumen;
}

/** Sentencia que deja en `ingestas` las filas realmente escritas (acumuladas en el día). */
export function sentenciaEscritas(fechaCne: string, previo: Cabecera, escritas: number): Sentencia {
  return {
    sql: 'UPDATE ingestas SET filas_escritas = ? WHERE fecha_cne = ?',
    params: [(previo.delDia?.filasEscritas ?? 0) + escritas + 1, fechaCne],
    filas: 1,
  };
}

function registrarEscritas(
  db: DatabaseSync,
  fechaCne: string,
  previo: EstadoPrevio,
  escritas: number,
) {
  const s = sentenciaEscritas(fechaCne, previo, escritas);
  db.prepare(s.sql).run(...s.params);
}
