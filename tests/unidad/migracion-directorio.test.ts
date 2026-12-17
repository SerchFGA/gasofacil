// T-008 PR B (RF-004, RN-03): la migración 0004 agrega la tabla de direcciones del DENUE y la vista
// pública de estaciones, sin razón social. Solo agrega: una base con datos la recibe sin perder nada.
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

const estacion = (db: DatabaseSync, id: number) =>
  db
    .prepare(
      `INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, alta, actualizada)
       VALUES (?, 'PL/1/EXP/ES/2015', 'EMPRESA INVENTADA SA DE CV', 19.4, -99.1, '2026-12-16', '2026-12-16')`,
    )
    .run(id);

const insertar = (db: DatabaseSync, id: number, cp: string | null = '06000', baja = 0) =>
  db
    .prepare(
      `INSERT INTO direcciones (place_id, edicion, eval_lat, eval_lon, eval_baja, eval_mun, distancia,
         tipo_vial, calle, numero, tipo_asent, colonia, cp)
       VALUES (?, 'denue-2026-05', 19.4, -99.1, ?, '09015', 12.5, 'AVENIDA', 'X', '1', 'COLONIA', 'Y', ?)`,
    )
    .run(id, baja, cp);

describe('migración 0004 (directorio)', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirSqlite(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    aplicarMigraciones(db, 'migrations');
  });

  it('desde cero crea direcciones sin índices extra y la vista pública', () => {
    // Hasta la 0004: la 0005 (T-013) vuelve a poner índices en estaciones.
    const db = baseHasta('0004_directorio.sql');
    expect(columnas(db, 'direcciones')).toEqual([
      'place_id',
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
    ]);
    const indices = db
      .prepare(
        "SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name IN ('direcciones', 'estaciones') AND sql IS NOT NULL",
      )
      .all();
    expect(indices).toEqual([]);
  });

  it('la vista pública no tiene razón social ni nombre_mostrado, y sí la dirección', () => {
    const cols = columnas(db, 'estaciones_publicas');
    expect(cols.some((c) => /razon|nombre_mostrado/.test(c))).toBe(false);
    expect(cols).toEqual(
      expect.arrayContaining([
        'place_id',
        'permiso',
        'cve_ent',
        'cve_mun',
        'calle',
        'colonia',
        'cp',
      ]),
    );
    estacion(db, 1);
    insertar(db, 1);
    expect(
      db.prepare('SELECT calle, cp FROM estaciones_publicas WHERE place_id = 1').get(),
    ).toEqual({
      calle: 'X',
      cp: '06000',
    });
  });

  it('rechaza una dirección de una estación que no existe, un CP mal formado y eval_baja fuera de 0 y 1', () => {
    expect(() => insertar(db, 99)).toThrow(/FOREIGN KEY/);
    estacion(db, 1);
    expect(() => insertar(db, 1, '6000')).toThrow(/CHECK/);
    expect(() => insertar(db, 1, '0600A')).toThrow(/CHECK/);
    expect(() => insertar(db, 1, '06000', 2)).toThrow(/CHECK/);
    insertar(db, 1, null);
  });

  it('una base con 0001 a 0003 y datos recibe la 0004 sin perder nada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    try {
      for (const f of ['0001_inicial.sql', '0002_periodos.sql', '0003_geografia.sql'])
        copyFileSync(join('migrations', f), join(dir, f));
      const vieja = abrirSqlite(':memory:');
      vieja.exec('PRAGMA foreign_keys = ON');
      aplicarMigraciones(vieja, dir);
      estacion(vieja, 1);
      copyFileSync(join('migrations', '0004_directorio.sql'), join(dir, '0004_directorio.sql'));
      expect(aplicarMigraciones(vieja, dir)).toEqual(['0004_directorio.sql']);
      expect(vieja.prepare('SELECT count(*) AS n FROM estaciones_publicas').get()).toEqual({
        n: 1,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
