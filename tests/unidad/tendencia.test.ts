// T-013 (RF-005): tendencia del promedio diario desde `agregados_diarios` y resumen nacional.
import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import {
  CONSULTAS_SITIO,
  leerEstado,
  leerPromedioPais,
  leerTendencia,
} from '../../src/lib/datos/consultas';
import { trazoDiario } from '../../src/lib/grafica';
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

  it('un día sin precios válidos (n = 0) no llega como punto', async () => {
    agregado('estado', '01', 'regular', '2026-12-29', null);
    agregado('estado', '01', 'regular', '2026-12-30', 2400);
    expect(await leerTendencia(db(), 'estado', '01', 'regular')).toHaveLength(1);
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
          .all(...['pais', 'MX', 'regular', '-30 days'].slice(0, n)) as { detail: string }[]
      ).map((f) => f.detail);
    for (const [sql, n] of [
      [CONSULTAS_SITIO.tendencia, 4],
      [CONSULTAS_SITIO.promedioPais, 0],
    ] as const) {
      const detalle = plan(sql, n).filter((x) => x.includes('agregados_diarios'));
      expect(detalle).toHaveLength(1);
      expect(detalle[0]).toMatch(/SEARCH .*PRIMARY KEY.*producto=\? AND fecha_cne/);
    }
  });

  it('en la semilla, el último día coincide con el promedio al vuelo', async () => {
    const otra = abrirSqlite(':memory:');
    aplicarMigraciones(otra, 'migrations');
    otra.exec(readFileSync('tests/fixtures/sitio/semilla.sql', 'utf8'));
    const t = await leerTendencia(d1Binding(otra), 'estado', '02', 'regular');
    const e = await leerEstado(d1Binding(otra), 'baja-california');
    expect(t.at(-1)).toEqual({ fecha: '2026-12-23', centavos: e!.promedio.regular });
  });
});
