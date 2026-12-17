// Dirección de cada estación desde el extracto del DENUE (T-008 PR B, RF-004, RN-03, RN-05). Corre
// después de la geografía: casi todos los días no hay estaciones pendientes y termina con una
// consulta, sin bajar el extracto ni escribir.
//
// Invariante: cada estación tiene una fila en `direcciones` con la edición del DENUE y el estado con
// que se evaluó (coordenadas, baja y municipio). Si alguno cambió, la estación está pendiente. Con
// pendientes no basta reevaluar solo esas: una estación nueva puede quitarle la unidad a otra, así
// que se empareja todo otra vez y se escriben solo las filas que cambian.
// - Una baja no compite y pierde la dirección; si se reactiva, vuelve a competir.
// - Coordenadas que no sirven (nulas, (0, 0) o fuera de México) conservan la dirección que tenía:
//   la misma regla que para el municipio, solo dentro de la misma edición del extracto (decisión
//   de Sergio del 2026-12-17).
// - La calle y la colonia se cruzan con la razón social de la CNE de la estación: si traen el
//   nombre del permisionario se descartan (RN-03; revisión de la punta del 2026-12-17). La razón
//   social se lee solo para eso, en memoria: nunca se escribe, ni va al resumen ni a un error.
//   Un cambio de razón social no deja pendiente a la estación: se vuelve a cruzar en la siguiente
//   reevaluación (edición nueva, o cambio de coordenadas, baja o municipio).
// El resumen solo trae conteos.
import type { SQLInputValue } from 'node:sqlite';
import type { BaseGeo } from '../geografia/asignar.ts';
import { CONSULTAS, PAGINA, type Fila, type Sentencia } from '../ingesta/ingesta.ts';
import { numero, type Parametros } from '../ingesta/parametros.ts';
import { emparejar, type EstacionPunto } from './emparejar.ts';
import { sinRazonSocial, type ConfigDirectorio, type UnidadDenue } from './extracto.ts';

export interface UmbralesDirectorio {
  toleranciaM: number;
  minConDireccionPct: number;
  limiteEscriturasDia: number;
  mexico: { lonMin: number; lonMax: number; latMin: number; latMax: number };
}

export function umbralesDirectorioDe(params: Parametros): UmbralesDirectorio {
  return {
    toleranciaM: numero(params, 'TOLERANCIA_DIRECCION_M'),
    minConDireccionPct: numero(params, 'MIN_CON_DIRECCION_PCT'),
    limiteEscriturasDia: numero(params, 'LIMITE_ESCRITURAS_DIA'),
    mexico: {
      lonMin: numero(params, 'MEXICO_LON_MIN'),
      lonMax: numero(params, 'MEXICO_LON_MAX'),
      latMin: numero(params, 'MEXICO_LAT_MIN'),
      latMax: numero(params, 'MEXICO_LAT_MAX'),
    },
  };
}

export interface ResumenDirectorio {
  estado: 'al-dia' | 'asignada' | 'abortada';
  edicion: string;
  estaciones: number;
  activas: number;
  pendientes: number;
  emparejadas: number; // activas con unidad del DENUE en esta corrida
  sinCoordenadas: number; // activas con coordenadas nulas, (0, 0) o fuera de México
  conservadas: number; // de esas, las que conservan una dirección anterior
  descartadasPorMunicipio: number;
  /** Calles y colonias descartadas por traer el nombre del permisionario de la CNE. */
  sinNombreCne: number;
  /** Activas con dirección (emparejadas o conservadas) sobre las activas, como quedarían. */
  conDireccionPct: number;
  filasEstimadas: number;
  filasEscritas: number;
  motivos: string[];
}

// Pendiente: sin fila, u otra edición, u otro estado de la estación que el evaluado.
const PENDIENTE = `(d.place_id IS NULL OR d.edicion IS NOT ? OR d.eval_lat IS NOT e.lat
  OR d.eval_lon IS NOT e.lon OR d.eval_baja IS NOT (e.baja IS NOT NULL)
  OR d.eval_mun IS NOT (e.cve_ent || e.cve_mun))`;

export const CONSULTAS_DIRECTORIO = {
  esquema:
    "SELECT name FROM sqlite_master WHERE (type = 'table' AND name = 'direcciones') OR (type = 'view' AND name = 'estaciones_publicas')",
  estado: `SELECT count(*) AS estaciones,
    coalesce(sum(CASE WHEN ${PENDIENTE} THEN 1 ELSE 0 END), 0) AS pendientes,
    coalesce(sum(CASE WHEN e.baja IS NULL THEN 1 ELSE 0 END), 0) AS activas,
    coalesce(sum(CASE WHEN e.baja IS NULL AND d.distancia IS NOT NULL THEN 1 ELSE 0 END), 0)
      AS con_direccion
    FROM estaciones e LEFT JOIN direcciones d ON d.place_id = e.place_id`,
  // Paginada por llave. La razón social solo sirve para cruzarla en memoria con la dirección.
  estaciones: `SELECT e.place_id, e.lat, e.lon, e.baja IS NOT NULL AS baja, e.razon_social,
    e.cve_ent || e.cve_mun AS mun, d.place_id AS guardada, d.edicion, d.eval_lat, d.eval_lon,
    d.eval_baja, d.eval_mun, d.distancia, d.tipo_vial, d.calle, d.numero, d.tipo_asent, d.colonia,
    d.cp
    FROM estaciones e LEFT JOIN direcciones d ON d.place_id = e.place_id
    WHERE e.place_id > ? ORDER BY e.place_id LIMIT ?`,
} as const;

// Un INSERT ... SELECT agrupado: el estado evaluado (coordenadas, baja y municipio) se copia de
// `estaciones` en SQL, y la guarda no escribe si la estación cambió entre la lectura y la
// escritura. `baja` va como 1 o null y se compara con IS NOT NULL: no depende del tipo con que D1
// enlace el parámetro. El DO UPDATE solo escribe si algo cambió: repetir un lote escribe 0 filas.
const CABEZA_DIRECCION =
  'WITH v (place_id, lat, lon, baja, mun, edicion, distancia, tipo_vial, calle, numero, tipo_asent, colonia, cp) AS (VALUES';
const COLUMNAS_ESCRITAS = [
  'edicion',
  'eval_lat',
  'eval_lon',
  'eval_baja',
  'eval_mun',
  'distancia',
  'tipo_vial',
  'calle',
  'numero',
  'tipo_asent',
  'colonia',
  'cp',
];
const COLA_DIRECCION = `) INSERT INTO direcciones (place_id, ${COLUMNAS_ESCRITAS.join(', ')})
SELECT e.place_id, v.edicion, e.lat, e.lon, e.baja IS NOT NULL, e.cve_ent || e.cve_mun, v.distancia,
  v.tipo_vial, v.calle, v.numero, v.tipo_asent, v.colonia, v.cp
FROM v JOIN estaciones e ON e.place_id = v.place_id
WHERE e.lat IS v.lat AND e.lon IS v.lon AND (e.baja IS NOT NULL) = (v.baja IS NOT NULL)
  AND (e.cve_ent || e.cve_mun) IS v.mun
ON CONFLICT (place_id) DO UPDATE SET ${COLUMNAS_ESCRITAS.map((c) => `${c} = excluded.${c}`).join(', ')}
WHERE ${COLUMNAS_ESCRITAS.map((c) => `direcciones.${c} IS NOT excluded.${c}`).join(' OR ')}`;

/**
 * Una fila de `direcciones`: [place_id, lat, lon, baja (1 o null), mun, edicion, distancia,
 * tipo_vial, calle, numero, tipo_asent, colonia, cp]. Pesa una fila escrita (tabla sin rowid ni
 * índices extra).
 */
export function filaDireccion(params: SQLInputValue[]): Sentencia {
  const marcas = params.map(() => '?').join(', ');
  return {
    sql: `${CABEZA_DIRECCION} (${marcas}) ${COLA_DIRECCION}`,
    params,
    grupo: { cabeza: CABEZA_DIRECCION, cola: COLA_DIRECCION },
    filas: 1,
  };
}

const pct = (n: number, de: number) => (de > 0 ? Number(((100 * n) / de).toFixed(2)) : 0);
const numeroONulo = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const textoONulo = (v: unknown) => (v === null || v === undefined ? null : String(v));

async function revisarEsquema(base: BaseGeo) {
  const nombres = new Set(
    (await base.leer(CONSULTAS_DIRECTORIO.esquema, [])).map((f) => String(f.name)),
  );
  if (!nombres.has('direcciones') || !nombres.has('estaciones_publicas'))
    throw new Error(
      'La base no tiene la migración 0004 (direcciones y estaciones_publicas). Aplícala antes de correr el directorio.',
    );
}

async function leerEstado(base: BaseGeo, edicion: string) {
  const [f] = await base.leer(CONSULTAS_DIRECTORIO.estado, [edicion]);
  return {
    estaciones: Number(f?.estaciones ?? 0),
    pendientes: Number(f?.pendientes ?? 0),
    activas: Number(f?.activas ?? 0),
    conDireccion: Number(f?.con_direccion ?? 0),
  };
}

async function leerEstaciones(base: BaseGeo, pagina: number): Promise<Fila[]> {
  const todas: Fila[] = [];
  let desde = -1;
  for (;;) {
    const filas = await base.leer(CONSULTAS_DIRECTORIO.estaciones, [desde, pagina]);
    todas.push(...filas);
    if (filas.length < pagina) return todas;
    desde = Number(filas[filas.length - 1]!.place_id);
  }
}

/** Lo que quedará guardado de una estación, en el orden de COLUMNAS_ESCRITAS. */
type Valores = (string | number | null)[];

export async function correrDirectorio(e: {
  base: BaseGeo;
  config: ConfigDirectorio;
  /** Se llama solo si hay pendientes: casi todos los días el extracto no se baja. */
  cargarExtracto: () => Promise<UnidadDenue[]>;
  umbrales: UmbralesDirectorio;
  ahora: Date;
  /** Estaciones por lectura (las pruebas la achican para cruzar páginas). */
  pagina?: number;
}): Promise<ResumenDirectorio> {
  const { base, config, umbrales: u } = e;
  const edicion = config.edicion;
  await revisarEsquema(base);
  const estado = await leerEstado(base, edicion);
  const resumen: ResumenDirectorio = {
    estado: 'al-dia',
    edicion,
    estaciones: estado.estaciones,
    activas: estado.activas,
    pendientes: estado.pendientes,
    emparejadas: 0,
    sinCoordenadas: 0,
    conservadas: 0,
    descartadasPorMunicipio: 0,
    sinNombreCne: 0,
    conDireccionPct: pct(estado.conDireccion, estado.activas),
    filasEstimadas: 0,
    filasEscritas: 0,
    motivos: [],
  };
  if (estado.pendientes === 0) return resumen;

  const unidades = await e.cargarExtracto();
  const filas = await leerEstaciones(base, e.pagina ?? PAGINA);
  const [hoy] = await base.leer(CONSULTAS.escritasHoy, [e.ahora.toISOString().slice(0, 10)]);

  const { lonMin, lonMax, latMin, latMax } = u.mexico;
  const utiles = (lat: number | null, lon: number | null) =>
    lat !== null &&
    lon !== null &&
    lon >= lonMin &&
    lon <= lonMax &&
    lat >= latMin &&
    lat <= latMax;
  const compiten: EstacionPunto[] = [];
  for (const f of filas) {
    const lat = numeroONulo(f.lat);
    const lon = numeroONulo(f.lon);
    if (Number(f.baja) === 0 && utiles(lat, lon))
      compiten.push({ placeId: Number(f.place_id), lat: lat!, lon: lon!, mun: textoONulo(f.mun) });
  }
  const { pares, descartadasPorMunicipio } = emparejar(compiten, unidades, u.toleranciaM);
  resumen.descartadasPorMunicipio = descartadasPorMunicipio;

  const sentencias: Sentencia[] = [];
  let conDireccion = 0;
  for (const f of filas) {
    const placeId = Number(f.place_id);
    const lat = numeroONulo(f.lat);
    const lon = numeroONulo(f.lon);
    const baja = Number(f.baja) !== 0;
    const mun = textoONulo(f.mun);
    // Dirección: [distancia, tipo_vial, calle, numero, tipo_asent, colonia, cp].
    let dir: Valores = [null, null, null, null, null, null, null];
    // Solo se conserva una dirección de la misma edición: con una edición nueva, la vieja se
    // publicaría con la edición nueva y la atribución (RN-09) mentiría.
    if (!baja && !utiles(lat, lon)) resumen.sinCoordenadas++;
    if (!baja && !utiles(lat, lon) && textoONulo(f.edicion) === edicion) {
      dir = [
        numeroONulo(f.distancia),
        textoONulo(f.tipo_vial),
        textoONulo(f.calle),
        textoONulo(f.numero),
        textoONulo(f.tipo_asent),
        textoONulo(f.colonia),
        textoONulo(f.cp),
      ];
    } else if (!baja) {
      const p = pares.get(placeId);
      if (p) {
        resumen.emparejadas++;
        const x = p.unidad;
        dir = [
          Math.round(p.distancia * 100) / 100,
          x.tipoVial,
          x.calle,
          x.numero,
          x.tipoAsent,
          x.colonia,
          x.cp,
        ];
      }
    }
    // Sin el nombre del permisionario de la CNE, también en una dirección conservada.
    const razon = String(f.razon_social ?? '');
    for (const i of [2, 5]) {
      const antes = dir[i] as string | null;
      dir[i] = sinRazonSocial(antes, razon);
      if (antes !== null && dir[i] === null) resumen.sinNombreCne++;
    }
    if (!baja && dir[0] !== null) conDireccion++;
    if (!baja && !utiles(lat, lon) && dir[0] !== null) resumen.conservadas++;
    const nuevo: Valores = [edicion, lat, lon, baja ? 1 : 0, mun, ...dir];
    const guardado: Valores = [
      textoONulo(f.edicion),
      numeroONulo(f.eval_lat),
      numeroONulo(f.eval_lon),
      numeroONulo(f.eval_baja),
      textoONulo(f.eval_mun),
      numeroONulo(f.distancia),
      textoONulo(f.tipo_vial),
      textoONulo(f.calle),
      textoONulo(f.numero),
      textoONulo(f.tipo_asent),
      textoONulo(f.colonia),
      textoONulo(f.cp),
    ];
    if (f.guardada !== null && f.guardada !== undefined && nuevo.every((v, i) => v === guardado[i]))
      continue;
    sentencias.push(
      filaDireccion([placeId, lat, lon, baja ? 1 : null, mun, edicion, ...dir] as SQLInputValue[]),
    );
  }
  resumen.filasEstimadas = sentencias.length;
  resumen.conDireccionPct = pct(conDireccion, estado.activas);

  // Compuertas antes de escribir.
  if (resumen.conDireccionPct < u.minConDireccionPct)
    resumen.motivos.push(
      `Quedarían ${conDireccion} de ${estado.activas} estaciones activas con dirección (${resumen.conDireccionPct}%); el mínimo es ${u.minConDireccionPct}%.`,
    );
  const yaHoy = Number(hoy?.n ?? 0);
  if (resumen.filasEstimadas + yaHoy > u.limiteEscriturasDia)
    resumen.motivos.push(
      `El directorio escribiría ${resumen.filasEstimadas} filas y hoy (UTC) la ingesta ya escribió ${yaHoy}; el límite de escrituras es ${u.limiteEscriturasDia}.`,
    );
  if (resumen.motivos.length > 0) return { ...resumen, estado: 'abortada' };

  resumen.filasEscritas = await base.escribir(sentencias);
  const despues = await leerEstado(base, edicion);
  if (despues.pendientes > 0)
    throw new Error(
      `Tras escribir quedan ${despues.pendientes} estaciones pendientes: la siguiente corrida las retoma.`,
    );
  return { ...resumen, estado: 'asignada' };
}
