// T-013 bloque 2: agregados diarios (país, estado, municipio) y el marcador `publicada`. Zona
// delicada: escribe en producción. Las cifras deben coincidir con las que las páginas calculan al
// vuelo (mismo VIGENTE y VALIDO, mismo redondeo), o la ficha y la gráfica dirían cosas distintas.
import type { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  CONSULTAS_AGREGADOS,
  correrAgregados,
  debePublicar,
  estadistica,
} from '../../scripts/ingesta/agregados.ts';
import { baseSqlite } from '../../scripts/geografia/asignar.ts';
import { leerEstado, leerFicha, leerMunicipio, leerPais } from '../../src/lib/datos/consultas';
import { d1Binding } from './apoyo/d1-binding';
import { baseHasta } from './apoyo/migraciones';

const AHORA = new Date('2026-12-25T00:31:00Z');
const UMBRALES = { limiteEscriturasDia: 200_000, variacionConteoPct: 10, avisoPurgaMin: 60 };

function base(): DatabaseSync {
  const db = baseHasta('0006_version_datos.sql');
  db.exec(`
    INSERT INTO entidades (cve_ent, nombre, slug) VALUES ('02', 'Baja California', 'baja-california'), ('14', 'Jalisco', 'jalisco');
    INSERT INTO municipios (cvegeo, cve_ent, cve_mun, nombre, slug) VALUES
      ('02004', '02', '004', 'Tijuana', 'tijuana'), ('02003', '02', '003', 'Tecate', 'tecate'),
      ('14039', '14', '039', 'Guadalajara', 'guadalajara');
    INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada, baja) VALUES
      (1, 'PL/1/EXP/ES/2015', 'EMPRESA INVENTADA UNO', 32.5, -117.0, '02', '004', '2026-12-15', '2026-12-24', NULL),
      (2, 'PL/2/EXP/ES/2015', 'EMPRESA INVENTADA DOS', 32.51, -117.01, '02', '004', '2026-12-15', '2026-12-24', NULL),
      (3, 'PL/3/EXP/ES/2015', 'EMPRESA INVENTADA TRES', 32.52, -117.02, '02', '004', '2026-12-15', '2026-12-24', NULL),
      (4, 'PL/4/EXP/ES/2015', 'EMPRESA INVENTADA CUATRO', 32.53, -117.03, '02', '004', '2026-12-15', '2026-12-24', NULL),
      (5, 'PL/5/EXP/ES/2015', 'EMPRESA INVENTADA CINCO', 32.57, -116.62, '02', '003', '2026-12-15', '2026-12-24', NULL),
      (6, 'PL/6/EXP/ES/2015', 'EMPRESA INVENTADA SEIS', 20.67, -103.35, '14', '039', '2026-12-15', '2026-12-24', NULL),
      (7, 'PL/7/EXP/ES/2015', 'EMPRESA INVENTADA SIETE', 32.6, -116.9, '02', NULL, '2026-12-15', '2026-12-24', NULL),
      (8, 'PL/8/EXP/ES/2015', 'EMPRESA INVENTADA OCHO', 32.54, -117.04, '02', '004', '2026-12-15', '2026-12-24', '2026-12-20');
    INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas, ausente_desde) VALUES
      (1, 'regular', 2300, '2026-12-20', '', NULL),
      (2, 'regular', 2301, '2026-12-20', '', NULL),
      (3, 'regular', 2310, '2026-12-20', '', NULL),
      (4, 'regular', 100, '2026-12-20', 'FUERA_DE_RANGO', NULL),
      (4, 'premium', 2500, '2026-12-20', '', NULL),
      (1, 'premium', 2600, '2026-12-20', 'SALTO_BRUSCO', NULL),
      (2, 'diesel', 2580, '2026-12-20', '', '2026-12-23'),
      (5, 'regular', 2410, '2026-12-20', '', NULL),
      (6, 'regular', 2350, '2026-12-20', '', NULL),
      (7, 'regular', 2380, '2026-12-20', '', NULL),
      (8, 'regular', 2000, '2026-12-20', '', NULL);
    INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada, cargada_en) VALUES
      ('2026-12-23', 'a', 'a', 'cargada', 8, 7, 0, 0, '2026-12-23T00:30:00Z', '2026-12-23T00:31:00Z'),
      ('2026-12-24', 'b', 'b', 'cargada', 8, 7, 0, 0, '2026-12-24T00:30:00Z', '2026-12-24T00:31:00Z'),
      ('2026-12-25', 'b', 'b', 'sin-cambio', 8, 7, 0, 0, '2026-12-25T00:20:00Z', NULL);
  `);
  return db;
}

const correr = (db: DatabaseSync, extra: Partial<Parameters<typeof correrAgregados>[0]> = {}) =>
  correrAgregados({
    base: baseSqlite(db),
    umbrales: UMBRALES,
    ahora: AHORA,
    resumenes: [{ estado: 'sin-cambio', filasEscritas: 0 }],
    huboFalla: false,
    revisarPurga: false,
    ...extra,
  });

const fila = (db: DatabaseSync, ambito: string, clave: string, producto: string) =>
  db
    .prepare(
      'SELECT fecha_cne, minimo, mediana, promedio, n FROM agregados_diarios WHERE ambito = ? AND clave = ? AND producto = ?',
    )
    .get(ambito, clave, producto) as
    { fecha_cne: string; minimo: number; mediana: number; promedio: number; n: number } | undefined;

const publicada = (db: DatabaseSync) =>
  (
    db.prepare("SELECT valor FROM version_datos WHERE clave = 'publicada'").get() as {
      valor: string;
    }
  ).valor;

describe('estadistica (enteros, como las páginas)', () => {
  it('promedio con el redondeo de ROUND(AVG()) y mediana con n par como media redondeada', () => {
    expect(estadistica([2300, 2301])).toEqual({
      minimo: 2300,
      mediana: 2301,
      promedio: 2301,
      n: 2,
    });
    expect(estadistica([2300, 2301, 2310])).toEqual({
      minimo: 2300,
      mediana: 2301,
      promedio: 2304,
      n: 3,
    });
    expect(estadistica([1, 2, 2, 2])).toEqual({ minimo: 1, mediana: 2, promedio: 2, n: 4 });
    expect(estadistica([])).toEqual({ minimo: null, mediana: null, promedio: null, n: 0 });
  });
});

describe('correrAgregados', () => {
  it('usa la fecha de la última ingesta cargada, no la de sin-cambio ni el reloj', async () => {
    const db = base();
    const r = await correr(db);
    expect(r.fecha).toBe('2026-12-24');
    expect(fila(db, 'pais', 'MX', 'regular')!.fecha_cne).toBe('2026-12-24');
  });

  it('cuenta solo precios vigentes, válidos y de estaciones sin baja', async () => {
    const db = base();
    await correr(db);
    // Tijuana regular: 2300, 2301, 2310 (la 4 es FUERA_DE_RANGO y la 8 tiene baja).
    expect(fila(db, 'municipio', '02004', 'regular')).toMatchObject({
      minimo: 2300,
      mediana: 2301,
      promedio: 2304,
      n: 3,
    });
    // Diésel de la 2 está ausente: no hay fila.
    expect(fila(db, 'municipio', '02004', 'diesel')).toBeUndefined();
    // SALTO_BRUSCO no excluye (solo FUERA_DE_RANGO).
    expect(fila(db, 'municipio', '02004', 'premium')).toMatchObject({ n: 2, minimo: 2500 });
  });

  it('una estación sin municipio cuenta en su estado y en el país, en ningún municipio', async () => {
    const db = base();
    await correr(db);
    expect(fila(db, 'estado', '02', 'regular')!.n).toBe(5); // 1, 2, 3, 5 y 7
    expect(fila(db, 'pais', 'MX', 'regular')!.n).toBe(6);
    const claves = (
      db.prepare("SELECT clave FROM agregados_diarios WHERE ambito = 'municipio'").all() as {
        clave: string;
      }[]
    ).map((f) => f.clave);
    expect(claves.every((c) => /^\d{5}$/.test(c))).toBe(true);
  });

  it('coincide con lo que las páginas calculan al vuelo', async () => {
    const db = base();
    await correr(db);
    const d1 = d1Binding(db) as never;
    const ficha = await leerFicha(d1, 'pl-1-exp-es-2015');
    expect(ficha!.promedios.municipio.regular).toBe(
      fila(db, 'municipio', '02004', 'regular')!.promedio,
    );
    expect(ficha!.promedios.estado.regular).toBe(fila(db, 'estado', '02', 'regular')!.promedio);
    // Y sale de las mismas estaciones (el conteo que se muestra junto al promedio).
    const conteo = fila(db, 'estado', '02', 'regular')!.n;
    expect(ficha!.promedios.estadoN.regular).toBe(conteo);
    expect((await leerEstado(d1, 'baja-california'))!.promedioN.regular).toBe(conteo);
    expect(ficha!.promedios.municipioN.regular).toBe(fila(db, 'municipio', '02004', 'regular')!.n);
    expect((await leerPais(d1)).promedioN.regular).toBe(fila(db, 'pais', 'MX', 'regular')!.n);
    const mun = await leerMunicipio(d1, 'baja-california', 'tijuana');
    const validos = mun!.estaciones
      .filter((e) => e.regular !== null && !(e.regular_banderas ?? '').includes('FUERA_DE_RANGO'))
      .map((e) => e.regular!);
    expect(Math.min(...validos)).toBe(fila(db, 'municipio', '02004', 'regular')!.minimo);
    expect(validos.length).toBe(fila(db, 'municipio', '02004', 'regular')!.n);
  });

  it('repetir no escribe nada y no publica si nada más escribió', async () => {
    const db = base();
    const primera = await correr(db);
    expect(primera.filasEscritas).toBeGreaterThan(0);
    expect(primera.publicada).toBe(true);
    const valor = publicada(db);
    const segunda = await correr(db);
    expect(segunda.estado).toBe('sin-cambio');
    expect(segunda.filasEscritas).toBe(0);
    expect(segunda.publicada).toBe(false);
    expect(publicada(db)).toBe(valor);
  });

  it('solo escribe los ámbitos que cambiaron', async () => {
    const db = base();
    await correr(db);
    db.exec(
      "UPDATE precios_actuales SET centavos = 2420 WHERE place_id = 5 AND producto = 'regular'",
    );
    // En producción un precio solo cambia con una ingesta cargada.
    const r = await correr(db, { resumenes: [{ estado: 'cargada', filasEscritas: 1 }] });
    // Tecate, Baja California y el país (regular).
    expect(r.filasEstimadas).toBe(3);
    expect(fila(db, 'municipio', '02003', 'regular')!.promedio).toBe(2420);
  });

  it('un ámbito que se queda sin precios válidos queda con n = 0 y nulos, sin borrarse', async () => {
    const db = base();
    await correr(db);
    db.exec("UPDATE precios_actuales SET ausente_desde = '2026-12-24' WHERE place_id = 6");
    await correr(db, { resumenes: [{ estado: 'cargada', filasEscritas: 1 }] });
    expect(fila(db, 'municipio', '14039', 'regular')).toMatchObject({
      n: 0,
      minimo: null,
      mediana: null,
      promedio: null,
    });
    expect(fila(db, 'estado', '14', 'regular')!.n).toBe(0);
  });

  it('sin ninguna ingesta cargada no escribe', async () => {
    const db = baseHasta('0006_version_datos.sql');
    const r = await correr(db);
    expect(r.estado).toBe('sin-fecha');
    expect(r.filasEscritas).toBe(0);
  });

  it('aborta sin escribir si pasaría el límite de escrituras del día', async () => {
    const db = base();
    db.exec(
      "UPDATE ingestas SET filas_escritas = 199995, cargada_en = '2026-12-25T00:10:00Z' WHERE fecha_cne = '2026-12-24'",
    );
    const r = await correr(db);
    expect(r.estado).toBe('abortada');
    expect(r.motivos.join(' ')).toMatch(/límite/);
    expect(fila(db, 'pais', 'MX', 'regular')).toBeUndefined();
  });

  it('aborta si el país cuenta muchos menos precios que la ingesta (lectura incompleta)', async () => {
    const db = base();
    db.exec("UPDATE ingestas SET precios = 100 WHERE fecha_cne = '2026-12-24'");
    const r = await correr(db);
    expect(r.estado).toBe('abortada');
    expect(fila(db, 'pais', 'MX', 'regular')).toBeUndefined();
  });

  it('cruza páginas al leer los precios', async () => {
    const db = base();
    const r = await correr(db, { pagina: 2 });
    expect(r.estado).toBe('escrita');
    expect(fila(db, 'pais', 'MX', 'regular')!.n).toBe(6);
  });

  it('publica si otro paso escribió aunque los agregados no cambien', async () => {
    const db = base();
    await correr(db);
    const antes = publicada(db);
    const r = await correr(db, {
      resumenes: [{ estado: 'cargada', filasEscritas: 10 }],
      ahora: new Date('2026-12-25T01:31:00Z'),
    });
    expect(r.publicada).toBe(true);
    expect(publicada(db)).not.toBe(antes);
    expect(publicada(db)).toBe('2026-12-25T01:31:00.000Z');
  });

  it('el aviso de purga falla si la versión anterior lleva más de una hora sin purgarse', async () => {
    const db = base();
    db.exec(
      "UPDATE version_datos SET valor = 'v1', actualizada = '2026-12-24T22:00:00Z' WHERE clave = 'publicada'",
    );
    const r = await correr(db, { revisarPurga: true });
    expect(r.motivos.join(' ')).toMatch(/purg/);
    // El aviso no es una compuerta: los agregados igual se escriben y la versión se publica.
    expect(r.estado).toBe('escrita');
    expect(r.publicada).toBe(true);
    // Sin el aviso encendido, nada.
    db.exec(
      "UPDATE version_datos SET valor = 'v1', actualizada = '2026-12-24T22:00:00Z' WHERE clave = 'publicada'",
    );
    expect((await correr(db)).motivos).toEqual([]);
  });

  it('lee los agregados guardados por la llave primaria, nunca recorriendo el historial', () => {
    const db = base();
    const plan = (
      db.prepare(`EXPLAIN QUERY PLAN ${CONSULTAS_AGREGADOS.guardados}`).all('2026-12-24') as {
        detail: string;
      }[]
    ).map((f) => f.detail);
    const sobreAgregados = plan.filter((d) => /agregados_diarios/.test(d));
    expect(sobreAgregados.length).toBeGreaterThan(0);
    for (const d of sobreAgregados)
      expect(d).toMatch(
        /SEARCH agregados_diarios USING PRIMARY KEY \(ambito=\? AND clave=\? AND producto=\? AND fecha_cne=\?\)/,
      );
  });

  it('en un intento sin cambios sale temprano: no lee los precios', async () => {
    const db = base();
    await correr(db);
    const b = baseSqlite(db);
    const leidas: string[] = [];
    const r = await correrAgregados({
      base: { ...b, leer: (sql, p) => (leidas.push(sql), b.leer(sql, p)) },
      umbrales: UMBRALES,
      ahora: new Date('2026-12-25T01:31:00Z'),
      resumenes: [{ estado: 'ya-cargada' }],
      huboFalla: false,
      revisarPurga: false,
    });
    expect(r.estado).toBe('sin-cambio');
    expect(r.publicada).toBe(false);
    expect(leidas).not.toContain(CONSULTAS_AGREGADOS.precios);
  });

  it('publica si la última carga es posterior a la última publicación (corte tras escribir)', async () => {
    const db = base();
    await correr(db);
    // Los agregados quedaron escritos pero la publicación falló: publicada sigue vieja.
    db.exec(
      "UPDATE version_datos SET valor = 'inicial', actualizada = '2026-12-24T00:00:00Z' WHERE clave = 'publicada'",
    );
    const r = await correr(db, { resumenes: [{ estado: 'ya-cargada' }] });
    expect(r.filasEscritas).toBe(0);
    expect(r.publicada).toBe(true);
  });

  it('las consultas no imprimen ni devuelven la razón social', () => {
    expect(Object.values(CONSULTAS_AGREGADOS).join(' ')).not.toMatch(/razon_social/);
  });
});

describe('debePublicar', () => {
  it('publica si algún paso cargó, escribió, falló o no dejó resumen', () => {
    expect(debePublicar([{ estado: 'sin-cambio', filasEscritas: 0 }], false, 0)).toBe(false);
    // La ingesta sin-cambio escribe su fila en `ingestas`, pero ninguna página cambia.
    expect(debePublicar([{ estado: 'sin-cambio', filasEscritas: 2 }], false, 0)).toBe(false);
    expect(
      debePublicar([{ estado: 'ya-cargada' }, { estado: 'al-dia', filasEscritas: 0 }], false, 0),
    ).toBe(false);
    expect(debePublicar([{ estado: 'cargada', filasEscritas: 0 }], false, 0)).toBe(true);
    expect(debePublicar([{ estado: 'asignada', filasEscritas: 4 }], false, 0)).toBe(true);
    expect(debePublicar([{ estado: 'sin-cambio' }], true, 0)).toBe(true);
    expect(debePublicar([null], false, 0)).toBe(true);
    expect(debePublicar([], false, 3)).toBe(true);
  });
});

describe('línea de comandos de los agregados', () => {
  it('exige un destino y junta los resúmenes', async () => {
    const { leerOpciones } = await import('../../scripts/ingesta/agregados-main.ts');
    expect(() => leerOpciones([])).toThrow(/destino/);
    expect(() => leerOpciones(['--d1', '--sqlite', 'x.db'])).toThrow(/destino/);
    expect(() => leerOpciones(['--d1', '--resumen'])).toThrow(/valor/);
    expect(() => leerOpciones(['--d1', '--otra'])).toThrow(/desconocida/);
    expect(
      leerOpciones(['--', '--d1', '--resumen', 'a.json', '--resumen', 'b.json', '--hubo-falla']),
    ).toMatchObject({
      d1: true,
      resumenes: ['a.json', 'b.json'],
      huboFalla: true,
      revisarPurga: false,
    });
  });

  it('un resumen que falta o no es JSON cuenta como null (mueve la versión)', async () => {
    const { leerResumen } = await import('../../scripts/ingesta/agregados-main.ts');
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'agr-'));
    writeFileSync(join(dir, 'bien.json'), '{"estado":"al-dia","filasEscritas":0}');
    writeFileSync(join(dir, 'mal.json'), 'no es json');
    expect(leerResumen(join(dir, 'bien.json'))).toEqual({ estado: 'al-dia', filasEscritas: 0 });
    expect(leerResumen(join(dir, 'mal.json'))).toBeNull();
    expect(leerResumen(join(dir, 'falta.json'))).toBeNull();
    expect(debePublicar([leerResumen(join(dir, 'bien.json'))], false, 0)).toBe(false);
  });
});
