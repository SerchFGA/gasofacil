// T-007: adaptador de D1 por REST, probado con un fetch falso que ejecuta las mismas sentencias
// en node:sqlite e impone los límites de D1 (100 parámetros por sentencia, batch atómico).
import { readFileSync } from 'node:fs';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { clienteD1, correrIngestaD1 } from '../../scripts/ingesta/db-d1.ts';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { correrIngesta } from '../../scripts/ingesta/ingesta.ts';
import { leerParametros, umbralesDe } from '../../scripts/ingesta/parametros.ts';

const PRECIOS = readFileSync('tests/fixtures/prices.xml', 'utf8');
const UBICACIONES = readFileSync('tests/fixtures/places.xml', 'utf8');
const umbrales = {
  ...umbralesDe(leerParametros(readFileSync('config/parametros.json', 'utf8'))),
  cuarentenaPct: 20,
  variacionConteoPct: 20,
};

interface Peticion {
  sentencias: { sql: string; params: SQLInputValue[] }[];
}

/** D1 falso: batch atómico sobre SQLite, límite de 100 parámetros y fallas a pedido. */
function d1Falso(db: DatabaseSync, opciones: { fallarEn?: number; mensaje?: string } = {}) {
  const peticiones: Peticion[] = [];
  const fetchFalso = async (_url: string | URL | Request, init?: RequestInit) => {
    const cuerpo = JSON.parse(String(init?.body)) as {
      sql?: string;
      params?: SQLInputValue[];
      batch?: { sql: string; params?: SQLInputValue[] }[];
    };
    const sentencias = cuerpo.batch ?? [{ sql: cuerpo.sql!, params: cuerpo.params ?? [] }];
    peticiones.push({
      sentencias: sentencias.map((s) => ({ sql: s.sql, params: s.params ?? [] })),
    });
    const error = (code: number, message: string) =>
      new Response(JSON.stringify({ success: false, errors: [{ code, message }], result: null }), {
        status: 400,
      });
    if (opciones.fallarEn === peticiones.length)
      return error(7500, opciones.mensaje ?? 'falla simulada');
    if (sentencias.some((s) => (s.params ?? []).length > 100))
      return error(7500, 'too many SQL variables');
    const result: unknown[] = [];
    db.exec('BEGIN');
    try {
      for (const s of sentencias) {
        const st = db.prepare(s.sql);
        if (/^\s*SELECT/i.test(s.sql)) {
          result.push({
            results: st.all(...(s.params ?? [])),
            meta: { rows_written: 0 },
            success: true,
          });
        } else {
          const r = st.run(...(s.params ?? []));
          result.push({ results: [], meta: { rows_written: Number(r.changes) }, success: true });
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      return error(7500, (e as Error).message);
    }
    return new Response(JSON.stringify({ success: true, errors: [], result }), { status: 200 });
  };
  return { fetch: fetchFalso as typeof fetch, peticiones };
}

const nuevaBase = () => {
  const db = abrirSqlite(':memory:');
  aplicarMigraciones(db, 'migrations');
  return db;
};
const volcar = (db: DatabaseSync) =>
  ['estaciones', 'precios_actuales', 'periodos_precio', 'cuarentena'].map((t) =>
    db.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all(),
  );

const DIAS = [
  { fecha: '2026-12-15', precios: PRECIOS },
  { fecha: '2026-12-16', precios: PRECIOS.replace('22.95', '22.49').replace('>27.9<', '>28.4<') },
  { fecha: '2026-12-17', precios: PRECIOS.replace('22.95', '23.10') },
];
const entrada = (d: (typeof DIAS)[number]) => ({
  preciosXml: d.precios,
  ubicacionesXml: UBICACIONES,
  fechaCne: d.fecha,
  umbrales,
  ahora: new Date(`${d.fecha}T00:30:00Z`),
});
const config = (f: typeof fetch, maxFilasPorPeticion?: number) =>
  clienteD1({ cuenta: 'cuenta', base: 'base', token: 'secreto', fetch: f, maxFilasPorPeticion });

describe('adaptador D1', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = nuevaBase();
  });

  it('deja la base igual que la ingesta en SQLite local, día tras día', async () => {
    const local = nuevaBase();
    const { fetch } = d1Falso(db);
    for (const d of DIAS) {
      const r = await correrIngestaD1({ cliente: config(fetch), ...entrada(d) });
      expect(r.estado).toBe(correrIngesta({ db: local, ...entrada(d) }).estado);
    }
    expect(volcar(db)).toEqual(volcar(local));
  });

  it('junta filas en INSERT de varias filas sin pasar de 100 parámetros', async () => {
    const { fetch, peticiones } = d1Falso(db);
    await correrIngestaD1({ cliente: config(fetch), ...entrada(DIAS[0]!) });
    const escritura = peticiones.find((p) => p.sentencias.some((s) => s.sql.startsWith('INSERT')))!;
    const estaciones = escritura.sentencias.filter((s) =>
      s.sql.startsWith('INSERT INTO estaciones'),
    );
    expect(estaciones).toHaveLength(1); // 9 estaciones en una sola sentencia
    for (const p of peticiones)
      for (const s of p.sentencias) expect(s.params.length).toBeLessThanOrEqual(100);
  });

  it('la carga del día va en una sola petición atómica cuando cabe', async () => {
    const { fetch, peticiones } = d1Falso(db);
    await correrIngestaD1({ cliente: config(fetch), ...entrada(DIAS[0]!) });
    const escrituras = peticiones.filter((p) =>
      p.sentencias.some((s) => /^\s*(INSERT|UPDATE)/.test(s.sql)),
    );
    expect(escrituras).toHaveLength(2); // la carga y la cuenta real de filas escritas
  });

  it('troceada, los cierres de periodo van antes que los vigentes que los reemplazan', async () => {
    const { fetch } = d1Falso(db);
    await correrIngestaD1({ cliente: config(fetch), ...entrada(DIAS[0]!) });
    const trozos = d1Falso(db);
    await correrIngestaD1({ cliente: config(trozos.fetch, 1), ...entrada(DIAS[1]!) });
    const orden = trozos.peticiones.flatMap((p) => p.sentencias.map((s) => s.sql.split(' (')[0]));
    const ultimoPeriodo = orden.lastIndexOf('INSERT INTO periodos_precio');
    const primerVigente = orden.indexOf('INSERT INTO precios_actuales');
    expect(ultimoPeriodo).toBeGreaterThan(-1);
    expect(ultimoPeriodo).toBeLessThan(primerVigente);
  });

  it('una corrida cortada a la mitad se completa al reintentar y queda igual que una sin corte', async () => {
    const limpia = nuevaBase();
    const { fetch } = d1Falso(limpia);
    for (const d of DIAS.slice(0, 2))
      await correrIngestaD1({ cliente: config(fetch), ...entrada(d) });

    // Lecturas en las peticiones 1 a 3; escrituras desde la 4 (periodos, vigentes, ingestas).
    for (let corte = 2; corte <= 9; corte++) {
      const otra = nuevaBase();
      const primero = d1Falso(otra);
      await correrIngestaD1({ cliente: config(primero.fetch), ...entrada(DIAS[0]!) });
      const roto = d1Falso(otra, { fallarEn: corte });
      await expect(
        correrIngestaD1({ cliente: config(roto.fetch, 1), ...entrada(DIAS[1]!) }),
      ).rejects.toThrow();
      const bien = d1Falso(otra);
      await correrIngestaD1({ cliente: config(bien.fetch, 1), ...entrada(DIAS[1]!) });
      expect(volcar(otra)).toEqual(volcar(limpia));
    }
  });

  it('un error de D1 no imprime SQL ni parámetros (hay razones sociales de personas)', async () => {
    const { fetch } = d1Falso(db, { fallarEn: 1, mensaje: 'algo falló con JUAN PEREZ LOPEZ' });
    const error = await correrIngestaD1({ cliente: config(fetch), ...entrada(DIAS[0]!) }).catch(
      (e: Error) => e,
    );
    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).not.toMatch(/JUAN|INSERT|SELECT|secreto/);
    expect(String((error as Error).message)).toMatch(/7500/);
  });

  it('pagina por llave al leer los vigentes', async () => {
    const { fetch } = d1Falso(db);
    await correrIngestaD1({ cliente: config(fetch), ...entrada(DIAS[0]!) });
    const lector = d1Falso(db);
    const cliente = config(lector.fetch);
    const filas = await cliente.leerPaginado(
      'SELECT place_id, producto FROM precios_actuales WHERE (place_id, producto) > (?, ?) ORDER BY place_id, producto LIMIT ?',
      (f) => [f.place_id as number, f.producto as string],
      [-1, ''],
      5,
    );
    expect(filas).toHaveLength(18);
    expect(lector.peticiones).toHaveLength(4); // 5 + 5 + 5 + 3
    for (const p of lector.peticiones) expect(p.sentencias[0]!.sql).not.toMatch(/OFFSET/i);
  });

  it('manda el token en el encabezado y apunta a la base indicada', async () => {
    let visto: { url: string; auth: string | null } | undefined;
    const espia = (async (url: string | URL | Request, init?: RequestInit) => {
      visto = { url: String(url), auth: new Headers(init?.headers).get('authorization') };
      return new Response(
        JSON.stringify({ success: true, errors: [], result: [{ results: [], meta: {} }] }),
      );
    }) as typeof fetch;
    await config(espia).leer('SELECT 1', []);
    expect(visto).toEqual({
      url: 'https://api.cloudflare.com/client/v4/accounts/cuenta/d1/database/base/query',
      auth: 'Bearer secreto',
    });
  });
});
