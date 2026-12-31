// Totales de los avisos (T-015, planeación 08): solo grupos grandes salen de la base.
import { expect, it } from 'vitest';
import parametros from '../../config/parametros.json';
import { argumentosTotales, consultaTotales } from '../../tools/totales-avisos.mjs';
import { baseAlertas, suscribir } from './apoyo/base-alertas';

const MIN = parametros.TOTALES_MIN_PERSONAS;
const totales = (n: number) => {
  const db = baseAlertas();
  for (let i = 1; i <= n; i++) suscribir(db, i, [1, 2, 3]);
  return db.prepare(consultaTotales(MIN)).all();
};

it('un grupo más chico que el mínimo no sale, ni en el total', () => {
  expect(totales(MIN - 1)).toEqual([]);
  expect(totales(0)).toEqual([]);
});

it('cuenta suscripciones y no gasolineras seguidas', () => {
  expect(totales(MIN)).toEqual([
    { lugar: 'Todo el país', suscripciones: MIN },
    { lugar: 'Tijuana, Baja California', suscripciones: MIN },
  ]);
});

it('una sola suscripción que sigue muchas del mismo municipio no sale', () => {
  const db = baseAlertas();
  const alta = db.prepare(
    `INSERT INTO estaciones (place_id, permiso, razon_social, cve_ent, cve_mun, alta, actualizada)
     VALUES (?, 'PL/' || ? || '/EXP/ES/2015', 'EMPRESA INVENTADA', '02', '004', 'x', 'x')`,
  );
  const ids = Array.from({ length: MIN + 5 }, (_, i) => 100 + i);
  for (const id of ids) alta.run(id, id);
  suscribir(db, 1, ids);
  expect(db.prepare(consultaTotales(MIN)).all()).toEqual([]);
});

it('no toca lo que identifica a un navegador, y solo lee', () => {
  const sql = consultaTotales(MIN);
  expect(sql).not.toMatch(/endpoint|p256dh|\bauth\b|producto|razon_social/i);
  expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b|;/i);
  expect(sql).not.toContain('\n');
  expect(argumentosTotales('abc', MIN)).toEqual(['d1', 'query', 'abc', '--sql', sql]);
});

it('un mínimo que no protege se rechaza', () => {
  for (const malo of [0, 1, 2.5, NaN, undefined]) expect(() => consultaTotales(malo)).toThrow();
});
