import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Abre una base SQLite local (mismo motor que D1). `:memory:` para pruebas. */
export function abrirSqlite(ruta: string): DatabaseSync {
  return new DatabaseSync(ruta);
}

/** Aplica en orden las migraciones de `dir` que falten (registro en `d1_migrations`, como D1). */
export function aplicarMigraciones(db: DatabaseSync, dir: string): string[] {
  db.exec(
    'CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT NOT NULL)',
  );
  const aplicadas = new Set(
    (db.prepare('SELECT name FROM d1_migrations').all() as { name: string }[]).map((r) => r.name),
  );
  const nuevas = readdirSync(dir)
    .filter((n) => n.endsWith('.sql') && !aplicadas.has(n))
    .sort();
  for (const nombre of nuevas) {
    db.exec('BEGIN');
    try {
      db.exec(readFileSync(join(dir, nombre), 'utf8'));
      db.prepare('INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)').run(
        nombre,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return nuevas;
}
