// Base en memoria con las migraciones hasta una dada (incluida): así la prueba de una migración
// afirma lo que esa migración deja y no cambia cuando llega otra (patrón de periodos.test.ts).
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { abrirSqlite, aplicarMigraciones } from '../../../scripts/ingesta/db-sqlite.ts';

export function baseHasta(ultima: string): DatabaseSync {
  const nombres = readdirSync('migrations')
    .filter((n) => n.endsWith('.sql') && n <= ultima)
    .sort();
  if (!nombres.includes(ultima)) throw new Error(`No existe la migración ${ultima}`);
  const dir = mkdtempSync(join(tmpdir(), 'migr-'));
  try {
    for (const n of nombres) copyFileSync(join('migrations', n), join(dir, n));
    const db = abrirSqlite(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    aplicarMigraciones(db, dir);
    return db;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
