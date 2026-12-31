// Páginas por marca (RF-013): qué marcas se publican, sus promedios y sus consultas.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import parametros from '../../config/parametros.json';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import {
  CONSULTAS_SITIO,
  leerEstacionesMarca,
  leerPromedioMarcas,
  type EstacionMarca,
} from '../../src/lib/datos/consultas';
import datos from '../../src/lib/marcas/estaciones.json';
import { MARCAS, marcaDe } from '../../src/lib/marcas/marcas';
import { resumenMarca } from '../../src/lib/marcas/resumen';
import { d1Binding } from './apoyo/d1-binding';

const fila = (
  n: number,
  regular: number | null,
  o: Partial<EstacionMarca> = {},
): EstacionMarca => ({
  permiso: `PL/${n}/EXP/ES/2015`,
  tipo_vial: null,
  calle: null,
  numero: null,
  dir_edicion: null,
  estacion_banderas: '',
  cve_ent: '22',
  cvegeo: '22011',
  estado: 'Querétaro',
  estado_slug: 'queretaro',
  municipio: 'El Marqués',
  municipio_slug: 'el-marques',
  regular,
  regular_banderas: regular === null ? null : '',
  premium: null,
  premium_banderas: null,
  diesel: null,
  diesel_banderas: null,
  ...o,
});

describe('catálogo', () => {
  it('solo las que llegan al mínimo, de la mayor a la menor, y un permiso en una sola marca', () => {
    const n = MARCAS.map((m) => m.permisos.length);
    expect(Math.min(...n)).toBeGreaterThanOrEqual(parametros.MARCA_MIN_ESTACIONES);
    expect(n).toEqual([...n].sort((a, b) => b - a));
    const todos = Object.values(datos.marcas).flat();
    expect(new Set(todos).size).toBe(todos.length);
    expect(todos.every((p) => /^(cne-)?pl-[\da-z-]+$/.test(p))).toBe(true);
  });

  it('una estación de una marca sin página no la enlaza', () => {
    expect(marcaDe(datos.marcas.g500[0]!)?.ruta).toBe('/marcas/g500/');
    expect(marcaDe(datos.marcas.orsan[0]!)).toBeNull();
    expect(marcaDe('pl-0-exp-es-2015')).toBeNull();
  });
});

describe('resumenMarca', () => {
  const o = { minEstado: 3, baratas: 2 };
  it('un precio fuera de rango no entra al promedio ni a las baratas', () => {
    const r = resumenMarca(
      [fila(1, 1, { regular_banderas: 'FUERA_DE_RANGO' }), fila(2, 2300), fila(3, 2401)],
      o,
    );
    expect(r.promedios.regular).toEqual({ centavos: 2351, n: 2 });
    expect(r.baratas.map((b) => b.regular)).toEqual([2300, 2401]);
    // Tres estaciones, pero solo dos con precio válido: no alcanza el mínimo.
    expect(r.estados).toMatchObject([{ estaciones: 3, promedio: null }]);
  });

  it('con una sola estación no hay promedio, y sin precios no falla', () => {
    expect(resumenMarca([fila(1, 2300)], o).promedios).toEqual({});
    expect(resumenMarca([], o)).toEqual({ promedios: {}, estados: [], baratas: [] });
    expect(resumenMarca([fila(1, null)], o).baratas).toEqual([]);
  });

  it('agrupa por estado, primero el que tiene más', () => {
    const jal = { cve_ent: '14', estado: 'Jalisco', estado_slug: 'jalisco' };
    const r = resumenMarca([fila(1, 2300, jal), fila(2, 2300), fila(3, 2310), fila(4, 2320)], o);
    expect(r.estados.map((e) => [e.nombre, e.estaciones, e.promedio])).toEqual([
      ['Querétaro', 3, 2310],
      ['Jalisco', 1, null],
    ]);
  });
});

describe('consultas', () => {
  let db: DatabaseSync;
  beforeAll(() => {
    db = abrirSqlite(':memory:');
    aplicarMigraciones(db, 'migrations');
    db.exec(readFileSync('tests/fixtures/sitio/semilla.sql', 'utf8'));
  });

  it('lee las activas de la lista y su promedio, sin la fuera de rango ni las bajas', async () => {
    const g500 = MARCAS.find((m) => m.id === 'g500')!;
    const filas = await leerEstacionesMarca(d1Binding(db), g500.permisos);
    expect(filas).toHaveLength(6);
    expect(filas.filter((f) => f.municipio === 'San Juan del Río')).toHaveLength(5);
    // Si falla aquí, la lista cambió: actualiza los permisos en semilla.sql.
    expect(await leerPromedioMarcas(d1Binding(db), MARCAS)).toEqual({
      g500: { centavos: 2470, n: 6 },
    });
    db.exec("UPDATE precios_actuales SET banderas = 'FUERA_DE_RANGO' WHERE place_id = 9");
    db.exec("UPDATE estaciones SET baja = '2026-12-22' WHERE place_id = 202");
    expect(await leerEstacionesMarca(d1Binding(db), g500.permisos)).toHaveLength(5);
    // Sin municipio no sale en la página de la marca, así que tampoco cuenta en el índice.
    db.exec('UPDATE estaciones SET cve_mun = NULL WHERE place_id = 203');
    expect(await leerPromedioMarcas(d1Binding(db), MARCAS)).toEqual({
      g500: { centavos: 2488, n: 3 },
    });
  });

  it('buscan por el índice de permiso, sin recorrer las estaciones', () => {
    for (const sql of [CONSULTAS_SITIO.estacionesMarca, CONSULTAS_SITIO.promedioMarcas]) {
      const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all('[]') as { detail: string }[]).map(
        (p) => p.detail,
      );
      expect(plan.join('\n')).toContain('idx_estaciones_permiso_url');
      expect(plan.filter((d) => /^SCAN/.test(d) && !/^SCAN j\b/.test(d))).toEqual([]);
    }
  });
});
