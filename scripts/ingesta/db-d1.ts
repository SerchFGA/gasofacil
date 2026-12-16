// Adaptador de D1 por la API REST (`/query`), para la ingesta que corre en GitHub Actions.
//
// Medido el 2026-12-16 en una base desechable: un batch REST es una sola transacción (si una
// sentencia falla no queda nada), 40,000 filas caben en una petición de 1.2 MB, y los mensajes de
// error de D1 no repiten los parámetros. Aun así, aquí nunca se imprime SQL ni parámetros: el
// registro de Actions es público y hay razones sociales de personas físicas.
import type { SQLInputValue } from 'node:sqlite';
import {
  armarEstadoPrevio,
  CONSULTAS,
  PAGINA,
  planificarIngesta,
  sentenciaEscritas,
  type EstadoPrevio,
  type Fila,
  type Resumen,
  type Sentencia,
} from './ingesta.ts';
import type { Umbrales } from './tipos.ts';

/** D1 acepta hasta 100 parámetros por sentencia, también dentro de un batch. */
const MAX_PARAMS = 100;
/** Filas por petición: la carga normal cabe en una sola petición atómica. */
const MAX_FILAS_POR_PETICION = 40_000;

export interface ConfigD1 {
  cuenta: string;
  base: string;
  token: string;
  fetch?: typeof fetch;
  maxFilasPorPeticion?: number;
}

interface Respuesta {
  success?: boolean;
  errors?: { code?: number }[];
  result?: { results?: Fila[]; meta?: { rows_written?: number } }[];
}

export interface ClienteD1 {
  leer(sql: string, params: SQLInputValue[]): Promise<Fila[]>;
  leerVarias(consultas: { sql: string; params: SQLInputValue[] }[]): Promise<Fila[][]>;
  leerPaginado(
    sql: string,
    llave: (f: Fila) => SQLInputValue[],
    inicio: SQLInputValue[],
    pagina?: number,
  ): Promise<Fila[]>;
  /** Ejecuta en orden; devuelve las filas escritas que reporta D1. */
  escribir(sentencias: Sentencia[]): Promise<number>;
}

/** Junta sentencias consecutivas del mismo grupo en INSERT de varias filas (sin cambiar el orden). */
export function agrupar(sentencias: Sentencia[], maxFilas = MAX_FILAS_POR_PETICION): Sentencia[] {
  const salida: Sentencia[] = [];
  let actual: {
    grupo: NonNullable<Sentencia['grupo']>;
    filas: SQLInputValue[][];
    peso: number;
  } | null = null;
  const cerrar = () => {
    if (!actual) return;
    const ancho = actual.filas[0]!.length;
    const marcas = `(${Array(ancho).fill('?').join(', ')})`;
    salida.push({
      sql: `${actual.grupo.cabeza} ${actual.filas.map(() => marcas).join(', ')} ${actual.grupo.cola}`,
      params: actual.filas.flat(),
      filas: actual.peso,
    });
    actual = null;
  };
  for (const s of sentencias) {
    const mismo =
      actual &&
      s.grupo &&
      actual.grupo.cabeza === s.grupo.cabeza &&
      actual.grupo.cola === s.grupo.cola &&
      actual.filas[0]!.length === s.params.length &&
      (actual.filas.length + 1) * s.params.length <= MAX_PARAMS &&
      actual.peso + s.filas <= maxFilas;
    if (!mismo) cerrar();
    if (!s.grupo) {
      salida.push(s);
      continue;
    }
    if (!actual) actual = { grupo: s.grupo, filas: [], peso: 0 };
    actual.filas.push(s.params);
    actual.peso += s.filas;
  }
  cerrar();
  return salida;
}

/** Parte en peticiones de hasta `maxFilas` filas estimadas, en el mismo orden. */
function trocear(sentencias: Sentencia[], maxFilas: number): Sentencia[][] {
  const trozos: Sentencia[][] = [];
  let actual: Sentencia[] = [];
  let peso = 0;
  for (const s of sentencias) {
    if (actual.length > 0 && peso + s.filas > maxFilas) {
      trozos.push(actual);
      actual = [];
      peso = 0;
    }
    actual.push(s);
    peso += s.filas;
  }
  if (actual.length > 0) trozos.push(actual);
  return trozos;
}

export function clienteD1(c: ConfigD1): ClienteD1 {
  const url = `https://api.cloudflare.com/client/v4/accounts/${c.cuenta}/d1/database/${c.base}/query`;
  const pedir = c.fetch ?? fetch;
  const maxFilas = c.maxFilasPorPeticion ?? MAX_FILAS_POR_PETICION;
  let peticion = 0;

  async function batch(sentencias: { sql: string; params: SQLInputValue[] }[]) {
    peticion++;
    const r = await pedir(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ batch: sentencias.map((s) => ({ sql: s.sql, params: s.params })) }),
    });
    const j = (await r.json().catch(() => ({}))) as Respuesta;
    if (!r.ok || !j.success || !Array.isArray(j.result)) {
      const codigos = (j.errors ?? []).map((e) => e.code ?? '?').join(', ') || 'sin código';
      // Solo el número de petición, el estado HTTP y los códigos: nada de SQL ni de datos.
      throw new Error(`D1 rechazó la petición ${peticion} (HTTP ${r.status}, códigos ${codigos}).`);
    }
    return j.result;
  }

  const cliente: ClienteD1 = {
    async leer(sql, params) {
      return (await batch([{ sql, params }]))[0]?.results ?? [];
    },
    async leerVarias(consultas) {
      return (await batch(consultas)).map((x) => x.results ?? []);
    },
    async leerPaginado(sql, llave, inicio, pagina = PAGINA) {
      const todas: Fila[] = [];
      let desde = inicio;
      for (;;) {
        const filas = await cliente.leer(sql, [...desde, pagina]);
        todas.push(...filas);
        if (filas.length < pagina) return todas;
        desde = llave(filas[filas.length - 1]!);
      }
    },
    async escribir(sentencias) {
      let escritas = 0;
      // En secuencia, nunca en paralelo: así un cierre de periodo llega antes que su vigente.
      for (const trozo of trocear(agrupar(sentencias, maxFilas), maxFilas)) {
        for (const x of await batch(trozo)) escritas += x.meta?.rows_written ?? 0;
      }
      return escritas;
    },
  };
  return cliente;
}

/** Lee el estado previo de D1: primero lo chico, para no leer miles de filas si no hace falta. */
export async function leerEstadoPrevioD1(
  cliente: ClienteD1,
  fechaCne: string,
  ahora: Date,
): Promise<EstadoPrevio> {
  const [delDia, ultimaCargada, ultimaFecha, escritasHoy] = await cliente.leerVarias([
    { sql: CONSULTAS.delDia, params: [fechaCne] },
    { sql: CONSULTAS.ultimaCargada, params: [fechaCne] },
    { sql: CONSULTAS.ultimaFecha, params: [] },
    { sql: CONSULTAS.escritasHoy, params: [ahora.toISOString().slice(0, 10)] },
  ]);
  return armarEstadoPrevio({
    delDia: delDia![0],
    ultimaCargada: ultimaCargada![0],
    ultimaFecha: ultimaFecha![0],
    escritasHoy: escritasHoy![0],
    vigentes: await cliente.leerPaginado(
      CONSULTAS.vigentes,
      (f) => [f.place_id as number, f.producto as string],
      [-1, ''],
    ),
    estaciones: await cliente.leerPaginado(
      CONSULTAS.estaciones,
      (f) => [f.place_id as number],
      [-1],
    ),
  });
}

/** Ingesta completa contra D1: lee el estado, planea y escribe. */
export async function correrIngestaD1(entrada: {
  cliente: ClienteD1;
  preciosXml: string;
  ubicacionesXml: string;
  fechaCne: string;
  umbrales: Umbrales;
  ahora: Date;
}): Promise<Resumen & { filasEscritas: number }> {
  const { cliente, ...resto } = entrada;
  const previo = await leerEstadoPrevioD1(cliente, resto.fechaCne, resto.ahora);
  const { resumen, sentencias } = planificarIngesta(resto, previo);
  if (sentencias.length === 0) return { ...resumen, filasEscritas: 0 };
  const escritas = await cliente.escribir(sentencias);
  if (resumen.estado === 'cargada') {
    await cliente.escribir([sentenciaEscritas(resto.fechaCne, previo, escritas)]);
  }
  return { ...resumen, filasEscritas: escritas };
}
