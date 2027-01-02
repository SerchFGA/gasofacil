// T-013 (RF-005): tendencia del promedio diario desde `agregados_diarios` y resumen nacional.
import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import {
  CONSULTAS_SITIO,
  leerEstado,
  leerLugares,
  leerPromedioEstados,
  leerPromedioPais,
  leerPaisHasta,
  leerSemana,
  leerTendencia,
} from '../../src/lib/datos/consultas';
import { posicionesDiarias, resumenTendencia, trazoDiario } from '../../src/lib/grafica';
import parametros from '../../config/parametros.json';
import { d1Binding } from './apoyo/d1-binding';

const LIENZO = { ancho: 100, alto: 40 };

describe('trazo diario', () => {
  it('une días seguidos, con el máximo arriba y el mínimo abajo', () => {
    const t = trazoDiario(
      [
        { fecha: '2026-12-20', centavos: 2300 },
        { fecha: '2026-12-21', centavos: 2400 },
        { fecha: '2026-12-22', centavos: 2350 },
      ],
      LIENZO,
    );
    expect(t).toEqual({ d: 'M0 40L50 0L100 20', minimo: 2300, maximo: 2400 });
  });

  it('un día sin dato es un hueco: no se une, y el día suelto queda como punto', () => {
    const t = trazoDiario(
      [
        { fecha: '2026-12-20', centavos: 2300 },
        { fecha: '2026-12-22', centavos: 2300 },
      ],
      LIENZO,
    );
    expect(t.d).toBe('M0 20h0M100 20h0');
  });

  it('con `rangoVisual` un cambio de un centavo se ve como tal, centrado en el eje', () => {
    const puntos = [
      { fecha: '2026-12-20', centavos: 2373 },
      { fecha: '2026-12-21', centavos: 2374 },
    ];
    const lienzo = { ...LIENZO, rangoVisual: 20 };
    expect(trazoDiario(puntos, lienzo)).toEqual({ d: 'M0 21L100 19', minimo: 2373, maximo: 2374 });
    expect(posicionesDiarias(puntos, lienzo)).toEqual([
      { x: 0, y: 21 },
      { x: 100, y: 19 },
    ]);
    // Un cambio mayor que el rango usa todo el alto, igual que sin él.
    const grande = [puntos[0]!, { fecha: '2026-12-21', centavos: 2500 }];
    expect(trazoDiario(grande, lienzo)).toEqual(trazoDiario(grande, LIENZO));
    expect(posicionesDiarias([], lienzo)).toEqual([]);
  });

  it('cruza el cambio de mes y de año sin hueco, y sin puntos no hay trazo', () => {
    const t = trazoDiario(
      [
        { fecha: '2026-12-31', centavos: 2300 },
        { fecha: '2027-01-01', centavos: 2300 },
      ],
      LIENZO,
    );
    expect(t.d).toBe('M0 20L100 20');
    expect(trazoDiario([], LIENZO)).toEqual({ d: '', minimo: null, maximo: null });
  });
});

describe('lectura de los agregados', () => {
  let bd: DatabaseSync;
  const db = () => d1Binding(bd);
  const agregado = (
    ambito: string,
    clave: string,
    producto: string,
    fecha: string,
    promedio: number | null,
  ) =>
    bd
      .prepare('INSERT INTO agregados_diarios VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ambito, clave, producto, fecha, promedio, promedio, promedio, promedio === null ? 0 : 3);
  const ingesta = (fecha: string, estado: string) =>
    bd
      .prepare(
        `INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones,
           precios, cambios, en_cuarentena, creada) VALUES (?, 'a', 'b', ?, 1, 1, 0, 0, ?)`,
      )
      .run(fecha, estado, `${fecha}T00:30:00Z`);

  beforeEach(() => {
    bd = abrirSqlite(':memory:');
    aplicarMigraciones(bd, 'migrations');
    ingesta('2026-12-30', 'cargada');
    ingesta('2026-12-31', 'sin-cambio');
  });

  it(`trae los últimos ${parametros.TENDENCIA_DIAS} días hasta la fecha del dato, en orden`, async () => {
    // 30 días terminan el 30 de diciembre: el primero es el 1 de diciembre.
    for (const f of ['2026-12-30', '2026-11-30', '2026-12-01', '2026-12-15'])
      agregado('municipio', '01001', 'regular', f, 2300);
    agregado('municipio', '01001', 'premium', '2026-12-15', 2500);
    agregado('municipio', '01002', 'regular', '2026-12-16', 2600);
    agregado('estado', '01', 'regular', '2026-12-16', 2700);
    const t = await leerTendencia(db(), 'municipio', '01001', 'regular');
    expect(t.map((p) => p.fecha)).toEqual(['2026-12-01', '2026-12-15', '2026-12-30']);
    expect(t[0]).toEqual({ fecha: '2026-12-01', centavos: 2300 });
  });

  it('con un mínimo de estaciones, los días con menos no llegan', async () => {
    agregado('municipio', '01001', 'regular', '2026-12-30', 2300);
    expect(await leerTendencia(db(), 'municipio', '01001', 'regular', 2)).toHaveLength(1);
    expect(await leerTendencia(db(), 'municipio', '01001', 'regular', 1000)).toHaveLength(0);
  });

  it('un día sin precios válidos (n = 0) no llega como punto', async () => {
    agregado('estado', '01', 'regular', '2026-12-29', null);
    agregado('estado', '01', 'regular', '2026-12-30', 2400);
    expect(await leerTendencia(db(), 'estado', '01', 'regular')).toHaveLength(1);
  });

  it('el cierre del año es el último día con dato hasta la fecha pedida', async () => {
    expect(await leerPaisHasta(db(), '2026-12-31')).toEqual({ fecha: null, promedio: {} });
    agregado('pais', 'MX', 'regular', '2026-12-29', 2390);
    agregado('pais', 'MX', 'regular', '2026-12-30', 2395);
    agregado('pais', 'MX', 'diesel', '2026-12-30', 2700);
    agregado('pais', 'MX', 'regular', '2027-01-02', 2500);
    expect(await leerPaisHasta(db(), '2026-12-31')).toEqual({
      fecha: '2026-12-30',
      promedio: { regular: 2395, diesel: 2700 },
    });
  });

  it('la semana compara con hace siete días, o con el primer día guardado después', async () => {
    expect(await leerSemana(db())).toEqual([]);
    agregado('pais', 'MX', 'regular', '2026-12-30', 2374);
    // Un solo día: se compara consigo mismo y la página lo descarta (resumirSemana).
    expect((await leerSemana(db()))[0]).toMatchObject({ desde: '2026-12-30', hasta: '2026-12-30' });
    agregado('pais', 'MX', 'regular', '2026-12-26', 2373);
    agregado('pais', 'MX', 'regular', '2026-12-22', 2200);
    agregado('estado', '01', 'regular', '2026-12-26', 2400);
    agregado('estado', '01', 'regular', '2026-12-30', 2390);
    // Sin uno de los dos días, el estado no entra.
    agregado('estado', '02', 'regular', '2026-12-30', 2390);
    agregado('municipio', '01001', 'regular', '2026-12-26', 1);
    agregado('municipio', '01001', 'regular', '2026-12-30', 2);
    const filas = (await leerSemana(db())).toSorted((a, b) => b.clave.localeCompare(a.clave));
    const dias = { producto: 'regular', desde: '2026-12-26', hasta: '2026-12-30' };
    expect(filas).toEqual([
      { clave: 'MX', ...dias, antes: 2373, hoy: 2374 },
      { clave: '01', ...dias, antes: 2400, hoy: 2390 },
    ]);
    agregado('pais', 'MX', 'regular', '2026-12-23', 2370);
    expect((await leerSemana(db()))[0]).toMatchObject({ clave: 'MX', desde: '2026-12-23' });
  });

  it('el promedio del país es el de la fecha del dato; uno viejo no se muestra como actual', async () => {
    agregado('pais', 'MX', 'regular', '2026-12-29', 2390);
    expect(await leerPromedioPais(db())).toEqual({});
    agregado('pais', 'MX', 'regular', '2026-12-30', 2395);
    agregado('pais', 'MX', 'premium', '2026-12-30', 2795);
    agregado('pais', 'MX', 'diesel', '2026-12-30', null);
    expect(await leerPromedioPais(db())).toEqual({ regular: 2395, premium: 2795 });
  });

  it('las dos lecturas van por la llave primaria, no recorren el historial', () => {
    const plan = (sql: string, n: number) =>
      (
        bd
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .all(...['pais', 'MX', 'regular', '-30 days', 2].slice(0, n)) as { detail: string }[]
      ).map((f) => f.detail);
    for (const [sql, n] of [
      [CONSULTAS_SITIO.tendencia, 5],
      [CONSULTAS_SITIO.promedioPais, 0],
    ] as const) {
      const detalle = plan(sql, n).filter((x) => x.includes('agregados_diarios'));
      expect(detalle).toHaveLength(1);
      expect(detalle[0]).toMatch(/SEARCH .*PRIMARY KEY.*producto=\? AND fecha_cne/);
    }
  });

  it('un día con una sola estación no es un promedio: no llega como punto', async () => {
    agregado('estado', '01', 'regular', '2026-12-29', 2300);
    agregado('estado', '01', 'regular', '2026-12-30', 2400);
    bd.exec("UPDATE agregados_diarios SET n = 1 WHERE fecha_cne = '2026-12-29'");
    expect(await leerTendencia(db(), 'estado', '01', 'regular')).toEqual([
      { fecha: '2026-12-30', centavos: 2400 },
    ]);
  });

  it('en la semilla, los agregados del último día son los de sus precios', () => {
    const otra = abrirSqlite(':memory:');
    aplicarMigraciones(otra, 'migrations');
    otra.exec(readFileSync('tests/fixtures/sitio/semilla.sql', 'utf8'));
    const calculo = (ambito: string, clave: string, extra = '') => `
      SELECT '${ambito}' AS ambito, ${clave} AS clave, p.producto, MIN(p.centavos) AS minimo,
             CAST(ROUND(AVG(p.centavos)) AS INTEGER) AS promedio, COUNT(*) AS n
      FROM precios_actuales p JOIN estaciones_ubicacion e ON e.place_id = p.place_id
      WHERE e.baja IS NULL AND p.ausente_desde IS NULL
        AND instr(p.banderas, 'FUERA_DE_RANGO') = 0 ${extra} GROUP BY 2, 3`;
    const reales = otra
      .prepare(
        `${calculo('pais', "'MX'")} UNION ALL ${calculo('estado', 'e.cve_ent')} UNION ALL
         ${calculo('municipio', 'e.cve_ent || e.cve_mun', 'AND e.cve_mun IS NOT NULL')} ORDER BY 1, 2, 3`,
      )
      .all();
    const guardados = otra
      .prepare(
        `SELECT ambito, clave, producto, minimo, promedio, n FROM agregados_diarios
         WHERE fecha_cne = '2026-12-23' ORDER BY 1, 2, 3`,
      )
      .all();
    expect(guardados).toHaveLength(21);
    expect(guardados).toEqual(reales);
  });

  it('el inicio y la página del estado dicen el mismo promedio, y el buscador lista sus lugares', async () => {
    const otra = abrirSqlite(':memory:');
    aplicarMigraciones(otra, 'migrations');
    otra.exec(readFileSync('tests/fixtures/sitio/semilla.sql', 'utf8'));
    const db = d1Binding(otra);
    const estados = await leerPromedioEstados(db);
    for (const [slug, cve] of [
      ['baja-california', '02'],
      ['queretaro', '22'],
    ] as const) {
      const pagina = await leerEstado(db, slug);
      expect(estados[cve]).toEqual(pagina!.promedio);
    }
    const lugares = await leerLugares(db);
    expect(lugares).toContainEqual({
      cve_ent: '22',
      nombre: 'Querétaro',
      slug: 'queretaro',
      n: 24,
    });
  });
});

describe('resumen de la tendencia', () => {
  it('con cero o un día no hay tendencia (el primer día en producción)', () => {
    expect(resumenTendencia([])).toBeNull();
    expect(resumenTendencia([{ fecha: '2026-12-28', centavos: 2300 }])).toBeNull();
  });

  it('dice la diferencia y cuenta los días sin dato', () => {
    const r = resumenTendencia([
      { fecha: '2026-12-28', centavos: 2300 },
      { fecha: '2026-12-31', centavos: 2290 },
      { fecha: '2027-01-01', centavos: 2305 },
    ]);
    expect(r).toMatchObject({ diferencia: 5, faltantes: 2 });
  });
});
