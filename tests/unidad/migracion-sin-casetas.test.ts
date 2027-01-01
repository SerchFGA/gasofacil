// T-019: la migración 0009 borra solo las dos tablas de la 0008 y deja todo lo demás igual.
import type { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { baseHasta } from './apoyo/migraciones';

const esquema = (db: DatabaseSync) =>
  (
    db.prepare('SELECT name, sql FROM sqlite_schema ORDER BY name').all() as {
      name: string;
      sql: string | null;
    }[]
  ).map((f) => `${f.name}: ${f.sql}`);

it('la 0009 deja la base como estaba antes de la 0008', () => {
  const antes = esquema(baseHasta('0007_alertas.sql'));
  expect(esquema(baseHasta('0008_casetas.sql'))).toHaveLength(antes.length + 2);
  expect(esquema(baseHasta('0009_sin_casetas.sql'))).toEqual(antes);
});
