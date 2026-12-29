// T-013 bloque 3 (RF-006, RN-06, ADR-16): qué zonas pide el teléfono, cuáles son las más cercanas
// y qué responde cada zona. Datos inventados (tests/fixtures/sitio/semilla.sql).
import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import parametros from '../../config/parametros.json';
import { armarZona } from '../../src/lib/cerca/respuesta';
import {
  distanciaM,
  leerNombreZona,
  masCercanas,
  zonasDe,
  type EstacionZona,
} from '../../src/lib/cerca/zonas';
import { CONSULTAS_SITIO, leerMedianas, leerZona } from '../../src/lib/datos/consultas';
import { d1Binding } from './apoyo/d1-binding';

describe('zonas que se piden', () => {
  it('la propia y las tres del lado al que se acerca el punto, en orden fijo', () => {
    expect(zonasDe(20.7, -100.4)).toEqual(['20_-101', '20_-100', '21_-101', '21_-100']);
    expect(zonasDe(20.2, -100.8)).toEqual(['19_-102', '19_-101', '20_-102', '20_-101']);
  });

  it('dos puntos del mismo cuadro piden lo mismo', () => {
    expect(zonasDe(20.51, -100.49)).toEqual(zonasDe(20.99, -100.01));
  });

  it('en la frontera no delata una franja: todo el cuadro pide lo mismo, también del otro lado', () => {
    const tijuana = ['32_-118', '32_-117', '33_-118', '33_-117'];
    for (const lat of [32.5, 32.53, 32.8, 32.81, 33.49])
      expect(zonasDe(lat, -117.02)).toEqual(tijuana);
    for (const lat of [13.5, 14.29, 14.31, 14.49])
      expect(zonasDe(lat, -92.2)).toEqual(['13_-93', '13_-92', '14_-93', '14_-92']);
    const { MEXICO_LAT_MIN, MEXICO_LAT_MAX, MEXICO_LON_MIN, MEXICO_LON_MAX } = parametros;
    for (const lat of [MEXICO_LAT_MIN, 14.6, 32.4, MEXICO_LAT_MAX])
      for (const lon of [MEXICO_LON_MIN, -117.4, -87.6, MEXICO_LON_MAX]) {
        const zonas = zonasDe(lat, lon)!;
        expect(zonas).toHaveLength(4);
        for (const z of zonas) expect(leerNombreZona(z), z).not.toBeNull();
      }
  });

  it('fuera de México, o sin un número, no pide nada', () => {
    expect(zonasDe(40.7, -74)).toBeNull();
    expect(zonasDe(4.6, -90)).toBeNull();
    // Justo pasando cada borde de los cuadros que tocan México.
    for (const [lat, lon] of [
      [33.5, -117],
      [13.49, -92],
      [20, -118.51],
      [20, -85.5],
    ])
      expect(zonasDe(lat!, lon!), `${lat}, ${lon}`).toBeNull();
    expect(zonasDe(NaN, -100)).toBeNull();
  });

  it('el radio cabe siempre antes del borde no pedido, también donde el grado es más angosto', () => {
    const lat = 33.5; // el borde norte del último cuadro que se atiende
    const medioGrado = distanciaM(lat, -110, lat, -109.5);
    expect(parametros.CERCA_RADIO_KM * 1000).toBeLessThan(medioGrado);
  });

  it('el nombre de una zona tiene una sola forma', () => {
    expect(leerNombreZona('32_-118')).toEqual({ lat: 32, lon: -118 });
    for (const malo of [
      '032_-118',
      '+32_-118',
      '32.5_-118',
      '32_-0',
      '32_-0118',
      '32',
      '',
      '34_-118',
      '32_-120',
      '12_-92',
      '20_-85',
      '32_-74',
      '32_-118 ',
      '1e1_-100',
    ])
      expect(leerNombreZona(malo), malo).toBeNull();
  });
});

describe('las más cercanas', () => {
  const con = (
    lat: number,
    lon: number,
    centavos: number | null,
    dudoso: 0 | 1 = 0,
  ): EstacionZona => [
    lat,
    lon,
    `E${lat}`,
    null,
    null,
    centavos === null ? null : [centavos, dudoso, []],
    null,
    null,
  ];

  it('elige por distancia y ordena por precio, igual que la fuerza bruta', () => {
    // Puntos repartidos sin azar, para que la prueba siempre sea la misma.
    const todas = Array.from({ length: 400 }, (_, i) =>
      con(20.5 + ((i * 37) % 400) / 1000, -100.5 + ((i * 91) % 400) / 1000, 2200 + ((i * 53) % 97)),
    );
    const r = masCercanas(todas, { lat: 20.7, lon: -100.3 }, 'regular');
    const esperadas = todas
      .map((e) => distanciaM(20.7, -100.3, e[0], e[1]))
      .filter((d) => d <= parametros.CERCA_RADIO_KM * 1000)
      .sort((a, b) => a - b)
      .slice(0, parametros.CERCA_MAX_LISTA);
    expect(r.map((x) => x.metros).sort((a, b) => a - b)).toEqual(esperadas);
    const precios = r.map((x) => x.precio[0]);
    expect(precios).toEqual([...precios].sort((a, b) => a - b));
  });

  it('salta las que no venden el combustible y las que quedan fuera del radio', () => {
    const e = [con(20.7, -100.3, null), con(21.4, -100.3, 2000), con(20.71, -100.3, 2400)];
    const r = masCercanas(e, { lat: 20.7, lon: -100.3 }, 'regular');
    expect(r.map((x) => x.precio[0])).toEqual([2400]);
    expect(masCercanas(e, { lat: 20.7, lon: -100.3 }, 'diesel')).toEqual([]);
  });

  it('un precio fuera de rango va al final aunque sea el menor (RN-02)', () => {
    const e = [con(20.7, -100.3, 1, 1), con(20.71, -100.3, 2400)];
    const r = masCercanas(e, { lat: 20.7, lon: -100.3 }, 'regular');
    expect(r.map((x) => x.precio[0])).toEqual([2400, 1]);
  });
});

describe('lo que responde una zona', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirSqlite(':memory:');
    aplicarMigraciones(db, 'migrations');
    db.exec(readFileSync('tests/fixtures/sitio/semilla.sql', 'utf8'));
  });
  const zona = async (lat: number, lon: number) =>
    armarZona(await leerZona(d1Binding(db), lat, lon));

  it('trae las activas de la zona, con fecha, edición, nombre, enlace y precios', async () => {
    const z = await zona(20, -101);
    expect(z.fecha).toBe('2026-12-23');
    expect(z.edicion).toBe('mayo de 2026');
    expect(z.estaciones).toHaveLength(24);
    expect(z.estaciones[4]).toEqual([
      20.55,
      -100.4,
      'Calle Corregidora 50',
      'Col. El Álamo',
      '/gasolineras/queretaro/queretaro/calle-corregidora-50-pl-9105-exp-es-2016/',
      [2390, 0, []],
      null,
      null,
    ]);
  });

  it('no trae las de baja ni las que no tienen punto; una zona vacía es una lista vacía', async () => {
    const texto = JSON.stringify(await zona(32, -118));
    expect(texto).toContain('9001');
    expect(texto).not.toContain('9016');
    expect((await zona(25, -101)).estaciones).toEqual([]);
    db.exec(`UPDATE estaciones SET banderas = 'SIN_UBICACION' WHERE place_id = 1`);
    expect(JSON.stringify(await zona(32, -118))).not.toContain('9001');
  });

  it('nunca trae al permisionario (RN-03)', async () => {
    expect(JSON.stringify(await zona(32, -118))).not.toMatch(/inventad/i);
  });

  it('cada precio llega con sus avisos, y el fuera de rango marcado', async () => {
    const e = (await zona(32, -118)).estaciones;
    const de = (permiso: string) => e.find((x) => x[4]?.includes(`pl-${permiso}-`))!;
    expect(de('9015')[5]).toEqual([1, 1, ['⚠ Dudoso']]);
    expect(de('9006')[5]).toEqual([2354, 0, ['⚠ Cambio brusco']]);
  });

  it('un precio atípico llega con su aviso aunque sea el más barato (RF-003, RN-02)', async () => {
    db.exec(
      `UPDATE precios_actuales SET centavos = 1865 WHERE place_id = 1 AND producto = 'regular'`,
    );
    const e = (await zona(32, -118)).estaciones.find((x) => x[4]?.includes('pl-9001-'))!;
    expect(e[5]).toEqual([1865, 0, ['⚠ Muy por debajo de lo normal, confírmalo']]);
  });

  it('la consulta entra por el índice de latitud', () => {
    const plan = (
      db.prepare(`EXPLAIN QUERY PLAN ${CONSULTAS_SITIO.zona}`).all() as { detail: string }[]
    )
      .map((f) => f.detail)
      .join(' | ');
    expect(plan).toMatch(/idx_estaciones_lat_lon/);
  });
});

describe('mediana de cada municipio', () => {
  it('un día sin agregados usa el último anterior, nunca uno posterior a la fecha del dato', async () => {
    const db = abrirSqlite(':memory:');
    aplicarMigraciones(db, 'migrations');
    db.exec(readFileSync('tests/fixtures/sitio/semilla.sql', 'utf8'));
    const leer = async () => await leerMedianas(d1Binding(db), ['22014', '02004']);
    expect((await leer())['22014']).toEqual({ regular: { mediana: 2390, n: 24 } });
    expect((await leer())['02004']!.diesel).toEqual({ mediana: 2612, n: 11 });
    db.exec(`DELETE FROM agregados_diarios WHERE fecha_cne = '2026-12-23';
      INSERT INTO agregados_diarios VALUES ('municipio', '22014', 'regular', '2026-12-24', 1, 1, 1, 24);`);
    expect((await leer())['22014']).toEqual({ regular: { mediana: 2390, n: 24 } });
    expect((await leer())['02004']!.diesel).toEqual({ mediana: 2615, n: 11 });
    expect(await leerMedianas(d1Binding(db), [])).toEqual({});
    // Una mediana de hace TENDENCIA_DIAS o más no juzga un precio de hoy; la de un día menos, sí.
    const dia = (n: number) =>
      new Date(Date.parse('2026-12-23') - n * 86_400_000).toISOString().slice(0, 10);
    const solo = (fecha: string) =>
      db.exec(`DELETE FROM agregados_diarios WHERE clave = '22014';
        INSERT INTO agregados_diarios VALUES ('municipio', '22014', 'regular', '${fecha}', 1, 1, 1, 24);`);
    solo(dia(parametros.TENDENCIA_DIAS));
    expect(await leerMedianas(d1Binding(db), ['22014'])).toEqual({});
    solo(dia(parametros.TENDENCIA_DIAS - 1));
    expect((await leer())['22014']).toEqual({ regular: { mediana: 1, n: 24 } });
  });
});
