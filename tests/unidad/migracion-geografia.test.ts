// T-008 (RF-004, RF-005): la migración 0003 agrega el catálogo de estados y municipios, la marca de
// capa cargada y las columnas geo_* de estaciones. Solo agrega: una base con datos la recibe sin
// perder nada. D1 hace cumplir las claves foráneas (medido el 2026-12-16), así que aquí se activan.
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { baseHasta } from './apoyo/migraciones';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';

const columnas = (db: DatabaseSync, tabla: string) =>
  (db.prepare(`SELECT name FROM pragma_table_info('${tabla}')`).all() as { name: string }[]).map(
    (c) => c.name,
  );

describe('migración 0003 (geografía)', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirSqlite(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    aplicarMigraciones(db, 'migrations');
  });

  it('desde cero crea el catálogo, capas_geo y las columnas geo_* sin índices en estaciones', () => {
    // Hasta la 0003: la 0005 (T-013) vuelve a poner índices en estaciones.
    const db = baseHasta('0003_geografia.sql');
    const tablas = (
      db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as { name: string }[]
    ).map((t) => t.name);
    expect(tablas).toEqual(expect.arrayContaining(['entidades', 'municipios', 'capas_geo']));
    expect(columnas(db, 'estaciones')).toEqual(
      expect.arrayContaining(['geo_lat', 'geo_lon', 'geo_distancia', 'geo_marco']),
    );
    // Cada índice en estaciones suma una fila escrita por estación: el de municipio es de T-013.
    const indices = db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'estaciones' AND sql IS NOT NULL",
      )
      .all();
    expect(indices).toEqual([]);
  });

  it('una base con 0001 y 0002 y datos recibe la 0003 sin perder nada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'migr-'));
    try {
      for (const n of ['0001_inicial.sql', '0002_periodos.sql'])
        copyFileSync(join('migrations', n), join(dir, n));
      const vieja = abrirSqlite(':memory:');
      aplicarMigraciones(vieja, dir);
      vieja
        .prepare(
          "INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, alta, actualizada) VALUES (1, 'PL/1', 'PRUEBA SA DE CV', 19.43, -99.13, '2026-12-15', '2026-12-15')",
        )
        .run();
      // Solo la 0003: las migraciones posteriores tienen su propia prueba.
      copyFileSync(join('migrations', '0003_geografia.sql'), join(dir, '0003_geografia.sql'));
      expect(aplicarMigraciones(vieja, dir)).toEqual(['0003_geografia.sql']);
      expect(
        vieja
          .prepare(
            'SELECT place_id, lat, lon, cve_ent, geo_lat, geo_lon, geo_distancia, geo_marco FROM estaciones',
          )
          .get(),
      ).toEqual({
        place_id: 1,
        lat: 19.43,
        lon: -99.13,
        cve_ent: null,
        geo_lat: null,
        geo_lon: null,
        geo_distancia: null,
        geo_marco: null,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('restricciones del catálogo', () => {
    const entidad = (cve: string, slug: string) =>
      db
        .prepare('INSERT INTO entidades (cve_ent, nombre, slug) VALUES (?, ?, ?)')
        .run(cve, 'E', slug);
    const municipio = (cvegeo: string, ent: string, mun: string, slug: string) =>
      db
        .prepare(
          'INSERT INTO municipios (cvegeo, cve_ent, cve_mun, nombre, slug) VALUES (?, ?, ?, ?, ?)',
        )
        .run(cvegeo, ent, mun, 'M', slug);

    beforeEach(() => {
      entidad('20', 'oaxaca');
      municipio('20318', '20', '318', 'san-pedro-mixtepec-318');
    });

    it('la clave de estado lleva dos caracteres y el slug de estado no se repite ni va vacío', () => {
      expect(() => entidad('2', 'otro')).toThrow();
      expect(() => entidad('21', 'oaxaca')).toThrow();
      expect(() => entidad('21', '')).toThrow();
    });

    it('cvegeo es la clave de estado más la municipal, de tres caracteres', () => {
      expect(() => municipio('20319', '20', '318', 'x')).toThrow();
      expect(() => municipio('2031', '20', '31', 'x')).toThrow();
      expect(() => municipio('20319', '20', '319', '')).toThrow();
    });

    it('el slug de municipio es único dentro del estado', () => {
      expect(() => municipio('20319', '20', '319', 'san-pedro-mixtepec-318')).toThrow();
      entidad('21', 'puebla');
      expect(() => municipio('21318', '21', '318', 'san-pedro-mixtepec-318')).not.toThrow();
    });

    it('un municipio de un estado que no está en el catálogo se rechaza', () => {
      expect(() => municipio('99001', '99', '001', 'x')).toThrow();
    });
  });
});
