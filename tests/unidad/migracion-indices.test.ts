// T-013 bloque 1 (ADR-14): la migración 0005 vuelve a poner índices en `estaciones` para que una
// ficha lea filas de su municipio, su estado o su caja, no la tabla entera, y agrega una vista
// angosta sin el join a `direcciones` para promedios y conteos. Solo agrega.
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { baseHasta } from './apoyo/migraciones';

const indices = (db: DatabaseSync, tabla: string) =>
  (
    db
      .prepare(
        "SELECT name, sql FROM sqlite_schema WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL ORDER BY name",
      )
      .all(tabla) as { name: string; sql: string }[]
  ).map((i) => i.name);

const plan = (db: DatabaseSync, sql: string, ...params: (string | number | null)[]) =>
  (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[])
    .map((f) => f.detail)
    .join(' | ');

describe('migración 0005 (índices del sitio)', () => {
  it('desde cero deja exactamente tres índices en estaciones y ninguno en direcciones', () => {
    const db = baseHasta('0005_indices_sitio.sql');
    expect(indices(db, 'estaciones')).toEqual([
      'idx_estaciones_lat_lon',
      'idx_estaciones_municipio',
      'idx_estaciones_permiso_url',
    ]);
    expect(indices(db, 'direcciones')).toEqual([]);
  });

  it('la vista angosta no trae razón social ni dirección', () => {
    const db = baseHasta('0005_indices_sitio.sql');
    const cols = (
      db.prepare("SELECT name FROM pragma_table_info('estaciones_ubicacion')").all() as {
        name: string;
      }[]
    ).map((c) => c.name);
    expect(cols).toEqual(['place_id', 'permiso', 'lat', 'lon', 'cve_ent', 'cve_mun', 'baja']);
  });

  it('una base con 0001 a 0004 y datos recibe la 0005 sin perder filas', () => {
    const db = baseHasta('0004_directorio.sql');
    db.exec(`
      INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada)
      VALUES (1, 'PL/1/EXP/ES/2015', 'EMPRESA INVENTADA SA DE CV', 21.88, -102.29, '01', '001', '2026-12-01', '2026-12-16'),
             (2, 'PL/2/EXP/ESA/2015', 'EMPRESA INVENTADA DOS SA DE CV', 21.89, -102.3, '01', '001', '2026-12-01', '2026-12-16');
    `);
    expect(aplicarMigraciones(db, 'migrations')).toContain('0005_indices_sitio.sql');
    expect(db.prepare('SELECT COUNT(*) AS n FROM estaciones').get()).toEqual({ n: 2 });
    expect(
      db
        .prepare(
          "SELECT place_id FROM estaciones_publicas WHERE lower(replace(permiso, '/', '-')) = ?",
        )
        .get('pl-2-exp-esa-2015'),
    ).toEqual({ place_id: 2 });
  });

  describe('planes de consulta', () => {
    const db = baseHasta('0005_indices_sitio.sql');

    it('la ficha se busca por el índice del segmento de URL, a través de la vista', () => {
      expect(
        plan(
          db,
          "SELECT place_id FROM estaciones_publicas WHERE lower(replace(permiso, '/', '-')) = ?",
          'pl-1-exp-es-2015',
        ),
      ).toMatch(/SEARCH \w+ USING (COVERING )?INDEX idx_estaciones_permiso_url/);
    });

    it('promedio del municipio y del estado: por índice y sin leer direcciones', () => {
      const mun = plan(
        db,
        `SELECT AVG(p.centavos) FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
         WHERE e.cve_ent = ? AND e.cve_mun = ? AND e.baja IS NULL`,
        '01',
        '001',
      );
      expect(mun).toMatch(
        /SEARCH \w+ USING (COVERING )?INDEX idx_estaciones_municipio \(cve_ent=\? AND cve_mun=\?\)/,
      );
      expect(mun).not.toMatch(/direcciones|SCAN (e|estaciones)\b/);
      const edo = plan(
        db,
        `SELECT AVG(p.centavos) FROM estaciones_ubicacion e JOIN precios_actuales p ON p.place_id = e.place_id
         WHERE e.cve_ent = ? AND e.baja IS NULL`,
        '01',
      );
      expect(edo).toMatch(
        /SEARCH \w+ USING (COVERING )?INDEX idx_estaciones_municipio \(cve_ent=\?\)/,
      );
      expect(edo).not.toMatch(/direcciones|SCAN (e|estaciones)\b/);
    });

    it('cercanas: rango de latitud por el índice de lat y lon', () => {
      expect(
        plan(
          db,
          `SELECT place_id FROM estaciones_publicas WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`,
          21,
          22,
          -103,
          -102,
        ),
      ).toMatch(/SEARCH e USING (COVERING )?INDEX idx_estaciones_lat_lon \(lat>\? AND lat<\?\)/);
    });
  });
});
