// T-007 (RF-001, RF-002, RF-003): carga por periodos, correcciones, ausencias, bajas y compuertas,
// contra SQLite con las migraciones reales.
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { baseHasta } from './apoyo/migraciones';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { correrIngesta } from '../../scripts/ingesta/ingesta.ts';
import { leerParametros, umbralesDe } from '../../scripts/ingesta/parametros.ts';
import type { Umbrales } from '../../scripts/ingesta/tipos.ts';

const fixture = (n: string) => readFileSync(`tests/fixtures/${n}`, 'utf8');
const PRECIOS = fixture('prices.xml');
const UBICACIONES = fixture('places.xml');
const base = umbralesDe(leerParametros(readFileSync('config/parametros.json', 'utf8')));
// El fixture es chico (9 estaciones): 1 de 19 precios en cuarentena es 5.3% y quitar una estación
// es 11%. Las compuertas se prueban abajo con cortes mayores.
const UMBRALES: Umbrales = { ...base, cuarentenaPct: 20, variacionConteoPct: 20 };

/** Quita un bloque <place place_id="id"> completo de un XML. */
const sinLugar = (xml: string, id: number) =>
  xml.replace(new RegExp(`<place place_id="${id}">[\\s\\S]*?<\\/place>`, 'g'), '');
/** Quita un producto de una estación (solo la primera aparición). */
const sinProducto = (xml: string, id: number, producto: string) =>
  xml.replace(
    new RegExp(
      `(<place place_id="${id}">[\\s\\S]*?)<gas_price type="${producto}">[^<]*<\\/gas_price>`,
    ),
    '$1',
  );

describe('T-007 · carga por periodos', () => {
  let db: DatabaseSync;
  const correr = (
    fecha: string,
    { precios = PRECIOS, ubicaciones = UBICACIONES, umbrales = UMBRALES, hora = '00:30' } = {},
  ) =>
    correrIngesta({
      db,
      preciosXml: precios,
      ubicacionesXml: ubicaciones,
      fechaCne: fecha,
      umbrales,
      ahora: new Date(`${fecha}T${hora}:00Z`),
    });
  const contar = (tabla: string) =>
    (db.prepare(`SELECT count(*) AS n FROM ${tabla}`).get() as { n: number }).n;
  const vigente = (id: number, producto: string) =>
    db
      .prepare(
        'SELECT centavos, desde, centavos_anterior AS anterior, ausente_desde AS ausente, banderas FROM precios_actuales WHERE place_id = ? AND producto = ?',
      )
      .get(id, producto) as
      | {
          centavos: number;
          desde: string;
          anterior: number | null;
          ausente: string | null;
          banderas: string;
        }
      | undefined;
  const periodos = (id: number, producto: string) =>
    db
      .prepare(
        'SELECT desde, hasta, centavos FROM periodos_precio WHERE place_id = ? AND producto = ? ORDER BY desde',
      )
      .all(id, producto);
  const ingesta = (fecha: string) =>
    db
      .prepare('SELECT estado, ubicaciones, filas_escritas FROM ingestas WHERE fecha_cne = ?')
      .get(fecha) as { estado: string; ubicaciones: number; filas_escritas: number } | undefined;
  const estacion = (id: number) =>
    db.prepare('SELECT baja, banderas FROM estaciones WHERE place_id = ?').get(id) as
      { baja: string | null; banderas: string } | undefined;

  beforeEach(() => {
    db = abrirSqlite(':memory:');
    aplicarMigraciones(db, 'migrations');
  });

  describe('esquema (0001 + 0002 desde cero)', () => {
    it('periodos_precio reemplaza a cambios_precio y las estaciones no tienen índices extra', () => {
      // Hasta la 0002: la 0005 (T-013) vuelve a poner índices en estaciones.
      const db = baseHasta('0002_periodos.sql');
      const tablas = (
        db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as {
          name: string;
        }[]
      ).map((t) => t.name);
      expect(tablas).toContain('periodos_precio');
      expect(tablas).not.toContain('cambios_precio');
      const indices = db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'index' AND tbl_name = 'estaciones'")
        .all();
      expect(indices).toEqual([]);
    });
    it('una base local que ya tenía 0001 con datos recibe 0002 sin romperse', () => {
      const dir = mkdtempSync(join(tmpdir(), 'migr-'));
      try {
        copyFileSync('migrations/0001_inicial.sql', join(dir, '0001_inicial.sql'));
        const vieja = abrirSqlite(':memory:');
        aplicarMigraciones(vieja, dir);
        vieja
          .prepare(
            "INSERT INTO precios_actuales (place_id, producto, centavos, desde) VALUES (1, 'regular', 2300, '2026-12-15')",
          )
          .run();
        // Solo 0001 y 0002: así la prueba no cambia con cada migración nueva.
        copyFileSync('migrations/0002_periodos.sql', join(dir, '0002_periodos.sql'));
        expect(aplicarMigraciones(vieja, dir)).toEqual(['0002_periodos.sql']);
        expect(vieja.prepare('SELECT centavos, ausente_desde FROM precios_actuales').get()).toEqual(
          {
            centavos: 2300,
            ausente_desde: null,
          },
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
    it('un periodo de longitud cero o invertido se rechaza', () => {
      const insertar = (desde: string, hasta: string) =>
        db
          .prepare("INSERT INTO periodos_precio VALUES (1, 'regular', ?, ?, 2300)")
          .run(desde, hasta);
      expect(() => insertar('2026-12-15', '2026-12-15')).toThrow();
      expect(() => insertar('2026-12-16', '2026-12-15')).toThrow();
    });
  });

  it('la primera carga escribe estaciones y vigentes, y ningún periodo cerrado', () => {
    const r = correr('2026-12-15');
    expect(r).toMatchObject({
      estado: 'cargada',
      estaciones: 9,
      precios: 18,
      enCuarentena: 1,
      ubicaciones: 9,
    });
    expect(contar('estaciones')).toBe(9);
    expect(contar('precios_actuales')).toBe(18);
    expect(contar('periodos_precio')).toBe(0);
    expect(contar('cuarentena')).toBe(1);
    expect(ingesta('2026-12-15')).toMatchObject({ estado: 'cargada', ubicaciones: 9 });
    expect(ingesta('2026-12-15')!.filas_escritas).toBeGreaterThan(0);
    expect(vigente(1001, 'regular')).toMatchObject({
      centavos: 2295,
      desde: '2026-12-15',
      anterior: null,
      ausente: null,
    });
  });

  it('correrla dos veces con el mismo archivo no escribe nada', () => {
    correr('2026-12-15');
    const antes = ingesta('2026-12-15');
    expect(correr('2026-12-15', { hora: '01:30' }).estado).toBe('ya-cargada');
    expect(ingesta('2026-12-15')).toEqual(antes);
  });

  it('un cambio cierra el periodo anterior y abre uno nuevo', () => {
    correr('2026-12-15');
    const r = correr('2026-12-16', { precios: PRECIOS.replace('22.95', '22.49') });
    expect(r).toMatchObject({ estado: 'cargada', cambios: 1 });
    expect(periodos(1001, 'regular')).toEqual([
      { desde: '2026-12-15', hasta: '2026-12-16', centavos: 2295 },
    ]);
    expect(vigente(1001, 'regular')).toMatchObject({
      centavos: 2249,
      desde: '2026-12-16',
      anterior: 2295,
    });
  });

  describe('días sin cambio y correcciones', () => {
    it('el mismo archivo al día siguiente deja una fila sin-cambio, que luego se vuelve cargada', () => {
      correr('2026-12-15');
      expect(correr('2026-12-16').estado).toBe('sin-cambio');
      expect(ingesta('2026-12-16')).toMatchObject({ estado: 'sin-cambio' });
      const r = correr('2026-12-16', { precios: PRECIOS.replace('22.95', '22.49'), hora: '01:30' });
      expect(r.estado).toBe('cargada');
      expect(ingesta('2026-12-16')).toMatchObject({ estado: 'cargada' });
      expect(contar('periodos_precio')).toBe(1);
    });

    it('un cambio solo en places no es «sin cambio»', () => {
      correr('2026-12-15');
      const r = correr('2026-12-16', {
        ubicaciones: UBICACIONES.replace('COMBUSTIBLES DEL VALLE', 'COMBUSTIBLES DEL MONTE'),
      });
      expect(r.estado).toBe('cargada');
    });

    it('otro archivo el mismo día corrige en sitio, sin periodos de cero días', () => {
      correr('2026-12-15');
      correr('2026-12-16', { precios: PRECIOS.replace('22.95', '22.49') });
      const r = correr('2026-12-16', { precios: PRECIOS.replace('22.95', '22.39'), hora: '01:30' });
      expect(r.estado).toBe('cargada');
      expect(periodos(1001, 'regular')).toEqual([
        { desde: '2026-12-15', hasta: '2026-12-16', centavos: 2295 },
      ]);
      expect(vigente(1001, 'regular')).toMatchObject({
        centavos: 2239,
        desde: '2026-12-16',
        anterior: 2295,
      });
    });

    it('si D-1 no cargó, el archivo viejo de las 00:20 se corrige con el real de la 01:20', () => {
      correr('2026-12-14');
      const viejo = PRECIOS.replace('22.95', '22.49'); // lo que la CNE publicó para el 15
      const real = PRECIOS.replace('22.95', '22.10'); // lo del 16
      expect(correr('2026-12-16', { precios: viejo }).estado).toBe('cargada');
      expect(correr('2026-12-16', { precios: real, hora: '01:30' }).estado).toBe('cargada');
      expect(vigente(1001, 'regular')).toMatchObject({
        centavos: 2210,
        desde: '2026-12-16',
        anterior: 2295,
      });
      expect(periodos(1001, 'regular')).toEqual([
        { desde: '2026-12-14', hasta: '2026-12-16', centavos: 2295 },
      ]);
    });

    it('un archivo igual al último día cargado no pisa el día de hoy', () => {
      correr('2026-12-15');
      correr('2026-12-16', { precios: PRECIOS.replace('22.95', '22.49') });
      const r = correr('2026-12-16', { hora: '12:30' }); // la CNE volvió a servir el del 15
      expect(r.estado).toBe('sin-cambio');
      expect(vigente(1001, 'regular')).toMatchObject({ centavos: 2249 });
    });

    it('rechaza una fecha anterior a la última cargada', () => {
      correr('2026-12-16');
      const r = correr('2026-12-15', { precios: PRECIOS.replace('22.95', '22.49') });
      expect(r.estado).toBe('abortada');
      expect(r.motivos.join(' ')).toMatch(/anterior/);
      expect(ingesta('2026-12-15')).toBeUndefined();
    });
  });

  describe('ausencias y regresos (los huecos quedan en la serie)', () => {
    it('un producto que deja de venir queda ausente, y al volver igual cierra el periodo con el hueco', () => {
      correr('2026-12-15');
      correr('2026-12-16', { precios: sinProducto(PRECIOS, 1001, 'premium') });
      expect(vigente(1001, 'premium')).toMatchObject({ centavos: 2790, ausente: '2026-12-16' });
      correr('2026-12-18');
      expect(periodos(1001, 'premium')).toEqual([
        { desde: '2026-12-15', hasta: '2026-12-16', centavos: 2790 },
      ]);
      expect(vigente(1001, 'premium')).toMatchObject({
        centavos: 2790,
        desde: '2026-12-18',
        ausente: null,
      });
    });

    it('si vuelve con otro precio, el periodo cierra el día en que dejó de venir', () => {
      correr('2026-12-15');
      correr('2026-12-16', { precios: sinProducto(PRECIOS, 1001, 'premium') });
      correr('2026-12-17', { precios: PRECIOS.replace('>27.9<', '>28.4<') });
      expect(periodos(1001, 'premium')).toEqual([
        { desde: '2026-12-15', hasta: '2026-12-16', centavos: 2790 },
      ]);
      expect(vigente(1001, 'premium')).toMatchObject({
        centavos: 2840,
        desde: '2026-12-17',
        anterior: 2790,
      });
    });

    it('una ausencia marcada por una corrida anterior del mismo día se deshace sin hueco', () => {
      correr('2026-12-15');
      correr('2026-12-16', { precios: sinProducto(PRECIOS, 1001, 'premium') });
      correr('2026-12-16', { precios: PRECIOS.replace('22.95', '22.49'), hora: '01:30' });
      expect(periodos(1001, 'premium')).toEqual([]);
      expect(vigente(1001, 'premium')).toMatchObject({
        centavos: 2790,
        desde: '2026-12-15',
        ausente: null,
      });
    });

    it('un producto en cuarentena cuenta como ausente', () => {
      correr('2026-12-15');
      const conflicto = PRECIOS.replace(
        '<gas_price type="regular">22.95</gas_price>',
        '<gas_price type="regular">22.95</gas_price></place><place place_id="1001"><gas_price type="regular">23.40</gas_price>',
      );
      correr('2026-12-16', { precios: conflicto });
      expect(vigente(1001, 'regular')).toMatchObject({ centavos: 2295, ausente: '2026-12-16' });
    });

    it('una estación que falta en places y en prices se da de baja, y al volver se reactiva', () => {
      correr('2026-12-15');
      correr('2026-12-16', {
        precios: sinLugar(PRECIOS, 1008),
        ubicaciones: sinLugar(UBICACIONES, 1008),
      });
      expect(estacion(1008)?.baja).toBe('2026-12-16');
      correr('2026-12-17', { precios: PRECIOS.replace('22.95', '22.49') });
      expect(estacion(1008)?.baja).toBeNull();
    });

    it('si solo falta en places no se da de baja: se marca SIN_UBICACION', () => {
      correr('2026-12-15');
      correr('2026-12-16', { ubicaciones: sinLugar(UBICACIONES, 1002) });
      expect(estacion(1002)).toMatchObject({ baja: null });
      expect(estacion(1002)!.banderas).toContain('SIN_UBICACION');
    });
  });

  it('guarda las banderas con el precio y en la estación', () => {
    correr('2026-12-15');
    expect(vigente(1006, 'diesel')!.banderas).toContain('FUERA_DE_RANGO');
    expect(vigente(1005, 'regular')!.banderas).toContain('SOBRE_TOPE');
    expect(vigente(1005, 'regular')!.banderas).toContain('PREMIUM_MENOR_REGULAR');
    expect(estacion(1007)!.banderas).toContain('SIN_COORDENADAS');
    expect(estacion(1008)!.banderas).toContain('FUERA_DE_MEXICO');
  });

  it('una corrección que resuelve un conflicto saca el producto de la cuarentena del día', () => {
    correr('2026-12-15');
    const cuarentenaDe = (f: string) =>
      db.prepare('SELECT place_id, producto FROM cuarentena WHERE fecha_cne = ?').all(f);
    expect(cuarentenaDe('2026-12-15')).toEqual([{ place_id: 1004, producto: 'diesel' }]);
    const sinConflicto = PRECIOS.replace('<gas_price type="diesel">21.02</gas_price>', '');
    expect(correr('2026-12-15', { precios: sinConflicto, hora: '01:30' }).estado).toBe('cargada');
    expect(cuarentenaDe('2026-12-15')).toEqual([]);
    expect(vigente(1004, 'diesel')).toMatchObject({ centavos: 2700 });
  });

  describe('banderas recalculadas cada día', () => {
    it('un tope nuevo marca SOBRE_TOPE aunque el precio no haya cambiado', () => {
      correr('2026-12-15');
      expect(vigente(1001, 'regular')!.banderas).not.toContain('SOBRE_TOPE');
      correr('2026-12-16', {
        precios: PRECIOS.replace('>27.9<', '>28.4<'),
        umbrales: { ...UMBRALES, topeRegularCentavos: 2200 },
      });
      expect(vigente(1001, 'regular')!.banderas).toContain('SOBRE_TOPE');
    });

    it('SALTO_BRUSCO se conserva mientras el precio no cambie', () => {
      correr('2026-12-15');
      correr('2026-12-16', { precios: PRECIOS.replace('22.95', '30.00') });
      expect(vigente(1001, 'regular')!.banderas).toContain('SALTO_BRUSCO');
      correr('2026-12-17', {
        precios: PRECIOS.replace('22.95', '30.00').replace('>27.9<', '>28.4<'),
      });
      expect(vigente(1001, 'regular')!.banderas).toContain('SALTO_BRUSCO');
    });
  });

  describe('compuertas', () => {
    it('aborta sin escribir si places pierde más estaciones que el umbral', () => {
      correr('2026-12-15');
      let truncado = UBICACIONES;
      for (const id of [1006, 1007, 1008, 1009]) truncado = sinLugar(truncado, id);
      const r = correr('2026-12-16', {
        precios: PRECIOS.replace('22.95', '22.49'),
        ubicaciones: truncado,
      });
      expect(r.estado).toBe('abortada');
      expect(r.motivos.join(' ')).toMatch(/places|ubicaciones/i);
      expect(contar('periodos_precio')).toBe(0);
      expect(estacion(1006)?.baja).toBeNull();
    });

    it('aborta sin escribir si las estaciones con precio varían más que el umbral', () => {
      correr('2026-12-15');
      let pocos = PRECIOS;
      for (const id of [1002, 1003, 1004, 1005]) pocos = sinLugar(pocos, id);
      const r = correr('2026-12-16', { precios: pocos });
      expect(r.estado).toBe('abortada');
      expect(r.motivos.join(' ')).toMatch(/estaciones cambió/);
      expect(vigente(1002, 'regular')).toMatchObject({ ausente: null });
      expect(ingesta('2026-12-16')).toBeUndefined();
    });

    it('aborta si la corrida más lo ya escrito ese día UTC pasa del límite de escrituras', () => {
      const r = correr('2026-12-15', { umbrales: { ...UMBRALES, limiteEscriturasDia: 10 } });
      expect(r.estado).toBe('abortada');
      expect(r.motivos.join(' ')).toMatch(/escritura/i);
      expect(contar('estaciones')).toBe(0);
    });

    it('cuenta lo escrito antes en el mismo día UTC', () => {
      correr('2026-12-15', { hora: '00:30' });
      const usadas = ingesta('2026-12-15')!.filas_escritas;
      // Mismo día UTC (00:30 y 01:30): la corrección cabe sola, pero no sumada a la primera carga.
      const r = correr('2026-12-15', {
        precios: PRECIOS.replace('22.95', '22.49'),
        hora: '01:30',
        umbrales: { ...UMBRALES, limiteEscriturasDia: usadas + 2 },
      });
      expect(r.estado).toBe('abortada');
    });
  });

  describe('estimación de escrituras (los índices de la 0005 también cuentan en D1)', () => {
    // El 2026-12-26 se estimaron 13,922 filas y D1 escribió 27,009: justo una más por cada una de
    // las 13,087 estaciones con otra ubicación, la de idx_estaciones_lat_lon.
    const OTRO_PRECIO = PRECIOS.replace('22.95', '22.49');
    const estimar = (ubicaciones: string) => {
      db = abrirSqlite(':memory:');
      aplicarMigraciones(db, 'migrations');
      correr('2026-12-15');
      return correr('2026-12-16', { precios: OTRO_PRECIO, ubicaciones }).filasEstimadas;
    };
    const cambiar = (de: string, a: string) => {
      const x = UBICACIONES.replace(de, a);
      expect(x).not.toBe(UBICACIONES);
      return x;
    };

    it('otra ubicación cuenta la fila y su índice', () => {
      expect(estimar(cambiar('19.4326', '19.4327')) - estimar(UBICACIONES)).toBe(2);
    });
    it('otro permiso cuenta la fila y su índice', () => {
      expect(
        estimar(cambiar('PL/1001/EXP/ES/2015', 'PL/1001/EXP/ES/2016')) - estimar(UBICACIONES),
      ).toBe(2);
    });
    it('otra razón social cuenta solo la fila: no está en ningún índice', () => {
      expect(
        estimar(cambiar('COMBUSTIBLES DEL VALLE DE PRUEBA', 'COMBUSTIBLES DEL CERRO DE PRUEBA')) -
          estimar(UBICACIONES),
      ).toBe(1);
    });
    it('un alta cuenta la fila y cada índice que tenga la tabla (falla si una migración agrega otro)', () => {
      const r = correr('2026-12-15');
      const indices = contar("sqlite_schema WHERE type = 'index' AND tbl_name = 'estaciones'");
      const otras = contar('precios_actuales') + contar('cuarentena') + 2;
      expect(r.filasEstimadas).toBe(contar('estaciones') * (1 + indices) + otras);
    });
  });

  it('un segundo día igual en places no reescribe ninguna estación', () => {
    correr('2026-12-15');
    const antes = db
      .prepare('SELECT place_id, actualizada FROM estaciones ORDER BY place_id')
      .all();
    correr('2026-12-16', { precios: PRECIOS.replace('22.95', '22.49') });
    expect(
      db.prepare('SELECT place_id, actualizada FROM estaciones ORDER BY place_id').all(),
    ).toEqual(antes);
  });
});
