// Lee la Red Nacional de Caminos del INEGI (GeoPackage, que es SQLite con geometrías WKB).
import { DatabaseSync } from 'node:sqlite';
import type { Maniobra, Tramo } from './grafo.ts';
import type { Plaza, Tarifas } from './peaje.ts';

/** No son para automóvil. */
const SIN_AUTO = new Set(['Peatonal', 'Andador', 'Vereda', 'Pasaje', 'Rampa de frenado']);
/** Metros por grado. Solo se usa para distancias de unos metros. */
const GRADO = 111_320;

export interface PesosRuta {
  /**
   * Una caseta se paga si ahorra un minuto por cada tantos pesos. Es alto a propósito: la ruta es la
   * más rápida y el peaje solo evita pagar por unos segundos.
   */
  RUTA_MINUTO_PESOS: number;
  /** Cuántas veces más lento se cuenta un camino sin pavimento. */
  RUTA_TERRACERIA: number;
}

export interface Red {
  lon: Float64Array;
  lat: Float64Array;
  tramos: Tramo[];
  maniobras: Maniobra[];
  metros: Map<number, number>;
  minutos: Map<number, number>;
  terraceria: Set<number>;
  /** Las casetas de cada tramo. */
  plazas: Map<number, Plaza[]>;
  tarifas: Tarifas;
  /** De qué año es la tarifa más vieja de cada plaza. */
  anio: Map<number, number>;
}

/** Posición de la geometría WKB: la cabecera del GeoPackage mide según su caja envolvente. */
const wkb = (g: Uint8Array) => 8 + [0, 32, 48, 48, 64][(g[3]! >> 1) & 7]!;
const vista = (g: Uint8Array) => new DataView(g.buffer, g.byteOffset, g.byteLength);

export function punto(g: Uint8Array): [number, number] {
  const o = wkb(g) + 5;
  return [vista(g).getFloat64(o, true), vista(g).getFloat64(o + 8, true)];
}

export function linea(g: Uint8Array): [number, number][] {
  const v = vista(g);
  const o = wkb(g);
  const tipo = Math.floor(v.getUint32(o + 1, true) / 1000);
  const paso = 8 * (tipo === 0 ? 2 : tipo === 3 ? 4 : 3);
  return Array.from({ length: v.getUint32(o + 5, true) }, (_, i) => [
    v.getFloat64(o + 9 + i * paso, true),
    v.getFloat64(o + 17 + i * paso, true),
  ]);
}

export function metrosALinea([x, y]: [number, number], l: [number, number][]): number {
  const kx = GRADO * Math.cos((y * Math.PI) / 180);
  const q = l.map(([a, b]) => [(a - x) * kx, (b - y) * GRADO] as const);
  let menor = Infinity;
  for (let i = 1; i < q.length; i++) {
    const [ax, ay] = q[i - 1]!;
    const [dx, dy] = [q[i]![0] - ax, q[i]![1] - ay];
    const s = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    menor = Math.min(menor, Math.hypot(ax + s * dx, ay + s * dy));
  }
  return menor;
}

export function leerRed(
  ruta: string,
  p: PesosRuta,
  corregir: Record<'excluidas' | 'invertidos' | 'dobles', ReadonlyMap<number, string>>,
  maxMetros: number,
): Red {
  const db = new DatabaseSync(ruta, { readOnly: true });
  const filas = <T>(sql: string, ...v: number[]) => db.prepare(sql).iterate(...v) as Iterable<T>;

  const nodo = new Map<number, number>();
  const lon: number[] = [];
  const lat: number[] = [];
  for (const u of filas<{ ID_UNION: number; geom: Uint8Array }>(
    'SELECT ID_UNION, geom FROM union_p',
  )) {
    nodo.set(u.ID_UNION, lon.length);
    const [x, y] = punto(u.geom);
    lon.push(x);
    lat.push(y);
  }

  const tarifas: Tarifas = new Map();
  const anio = new Map<number, number>();
  for (const t of filas<{
    ID_PLAZA: number;
    ID_PLAZA_E: number;
    T_AUTO: number;
    FECHA_ACT: string;
  }>('SELECT ID_PLAZA, ID_PLAZA_E, T_AUTO, FECHA_ACT FROM tarifas')) {
    tarifas.set(t.ID_PLAZA, (tarifas.get(t.ID_PLAZA) ?? new Map()).set(t.ID_PLAZA_E, t.T_AUTO));
    const de = Number(t.FECHA_ACT.slice(0, 4));
    anio.set(t.ID_PLAZA, Math.min(anio.get(t.ID_PLAZA) ?? de, de));
  }

  const plazas = new Map<number, Plaza[]>();
  const cerca = db.prepare(
    `SELECT r.ID_RED, r.geom FROM rtree_red_vial_geom t JOIN red_vial r ON r.fid = t.id
     WHERE t.minx < ?1 + ?3 AND t.maxx > ?1 - ?3 AND t.miny < ?2 + ?3 AND t.maxy > ?2 - ?3`,
  );
  for (const z of filas<{
    ID_PLAZA: number;
    NOMBRE: string;
    SECCION: string;
    FUNCIONAL: string;
    geom: Uint8Array;
  }>('SELECT ID_PLAZA, NOMBRE, SECCION, FUNCIONAL, geom FROM plaza_cobro')) {
    if (corregir.excluidas.has(z.ID_PLAZA)) continue;
    const c = punto(z.geom);
    const [mejor] = (cerca.all(c[0], c[1], 0.0005) as { ID_RED: number; geom: Uint8Array }[])
      .map((r) => ({ id: r.ID_RED, m: metrosALinea(c, linea(r.geom)) }))
      .sort((a, b) => a.m - b.m);
    if (!mejor || mejor.m > maxMetros)
      throw new Error(`La caseta ${z.ID_PLAZA} no está en un tramo.`);
    const plaza = {
      id: z.ID_PLAZA,
      nombre: z.NOMBRE,
      seccion: z.SECCION,
      entrada: z.FUNCIONAL === 'Entrada',
    };
    plazas.set(mejor.id, [...(plazas.get(mejor.id) ?? []), plaza]);
  }

  const tramos: Tramo[] = [];
  const metros = new Map<number, number>();
  const minutosDe = new Map<number, number>();
  const terraceria = new Set<number>();
  for (const r of filas<{
    ID_RED: number;
    TIPO_VIAL: string;
    COND_PAV: string;
    CIRCULA: string;
    VELOCIDAD: string;
    UNION_INI: number;
    UNION_FIN: number;
    LONGITUD: number;
  }>(
    `SELECT ID_RED, TIPO_VIAL, COND_PAV, CIRCULA, VELOCIDAD, UNION_INI, UNION_FIN, LONGITUD FROM red_vial
     WHERE ESTATUS = 'Habilitado' AND CONDICION <> 'En construcción - cerrado'
       AND CIRCULA IN ('Dos sentidos', 'Un sentido')`,
  )) {
    const puntas = [nodo.get(r.UNION_INI), nodo.get(r.UNION_FIN)];
    const [a, b] = corregir.invertidos.has(r.ID_RED) ? puntas.reverse() : puntas;
    const kmh = Number(r.VELOCIDAD);
    if (SIN_AUTO.has(r.TIPO_VIAL) || a === undefined || b === undefined || !(kmh > 0)) continue;
    const sinPavimento = r.COND_PAV === 'Sin pavimento';
    const km = r.LONGITUD / 1000;
    const minutos = (km / kmh) * 60 * (sinPavimento ? p.RUTA_TERRACERIA : 1);
    // Aquí no se sabe por dónde se entró: pesa la tarifa más alta de la plaza. Con una menor, la ruta
    // saldría por una rampa y volvería a entrar para pagar el tramo parcial.
    const peaje = (plazas.get(r.ID_RED) ?? []).reduce(
      (s, x) => s + Math.max(0, ...(tarifas.get(x.id)?.values() ?? [])),
      0,
    );
    const peso = minutos * p.RUTA_MINUTO_PESOS + peaje;
    const unSentido = r.CIRCULA === 'Un sentido' && !corregir.dobles.has(r.ID_RED);
    tramos.push({ id: r.ID_RED, a, b, peso, unSentido });
    metros.set(r.ID_RED, r.LONGITUD);
    minutosDe.set(r.ID_RED, minutos);
    if (sinPavimento) terraceria.add(r.ID_RED);
  }

  // Las de tres tramos o más prohíben una secuencia, no un giro: no se aplican.
  const maniobras: Maniobra[] = [];
  for (const m of filas<{ ID_UNION: number; ID_RED1: string; ID_RED2: string }>(
    `SELECT ID_UNION, ID_RED1, ID_RED2 FROM maniobra_prohibida WHERE ID_RED2 <> 'N/A' AND ID_RED3 = 'N/A'`,
  )) {
    const cruce = nodo.get(m.ID_UNION);
    if (cruce !== undefined) maniobras.push({ cruce, de: Number(m.ID_RED1), a: Number(m.ID_RED2) });
  }
  db.close();
  return {
    ...{ lon: Float64Array.from(lon), lat: Float64Array.from(lat) },
    ...{ tramos, maniobras, metros, minutos: minutosDe, terraceria, plazas, tarifas, anio },
  };
}
