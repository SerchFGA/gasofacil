// T-015: la 0007 solo agrega, y al borrar una suscripción se va también lo que seguía.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { baseAlertas, idDe, suscribir } from './apoyo/base-alertas';
import { baseHasta } from './apoyo/migraciones';

const objetos = (ultima: string) =>
  baseHasta(ultima)
    .prepare("SELECT type || ' ' || name || ' ' || coalesce(sql, '') AS o FROM sqlite_schema")
    .all()
    .map((f) => String(f.o));

it('no cambia ni quita nada de lo que ya había', () => {
  const sql = readFileSync('migrations/0007_alertas.sql', 'utf8').replace(/--.*$/gm, '');
  expect(sql).not.toMatch(/\b(DROP|ALTER|DELETE FROM|UPDATE)\b/i);
  expect(objetos('0007_alertas.sql')).toEqual(
    expect.arrayContaining(objetos('0006_version_datos.sql')),
  );
});

it('borrar una suscripción borra lo que seguía, y nada de las demás', () => {
  const db = baseAlertas();
  suscribir(db, 1, [1, 2]);
  suscribir(db, 2, [3]);
  db.prepare('DELETE FROM suscripciones_push WHERE id = ?').run(idDe(1));
  expect(db.prepare('SELECT place_id FROM seguidas_push').all()).toEqual([{ place_id: 3 }]);
});
