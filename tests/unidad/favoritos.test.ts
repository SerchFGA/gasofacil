// T-014 (RF-010): favoritos en el teléfono y el cambio de cada uno contra el día anterior.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { leerPreciosMunicipio } from '../../src/lib/datos/precios-municipio';
import {
  actualizar,
  ahorro,
  combinar,
  fechaComun,
  leerFavoritos,
  nombresAhorro,
  ordenar,
  rutaPrecios,
  textoCambio,
  type Favorito,
} from '../../src/lib/favoritos';
import { cabecerasDe } from '../../src/lib/seo/cabeceras';
import { d1Binding } from './apoyo/d1-binding';

const fav = (id: string, centavos: number | null, mas: Partial<Favorito> = {}): Favorito => ({
  id,
  nombre: `Calle ${id}`,
  lugar: 'Tijuana',
  ruta: `/gasolineras/baja-california/tijuana/${id}/`,
  fecha: '2026-12-23',
  precios: centavos === null ? {} : { regular: [centavos, 0, [], null] },
  ...mas,
});

describe('lo guardado en el teléfono', () => {
  it('va y vuelve igual', () => {
    const lista = [fav('pl-1', 2300), fav('pl-2', null, { fuera: true })];
    expect(leerFavoritos(JSON.stringify(lista))).toEqual(lista);
  });

  it('una fecha imposible no se muestra', () => {
    const f = fav('pl-1', 2300, { fecha: '2026-99-99' });
    expect(leerFavoritos(JSON.stringify([f]))[0]!.fecha).toBeNull();
    // «2026» a secas es una fecha válida para el navegador, pero no dice de qué día es.
    expect(leerFavoritos(JSON.stringify([{ ...f, fecha: '2026' }]))[0]!.fecha).toBeNull();
  });

  it('ignora lo roto, lo repetido y las rutas que no son de una gasolinera', () => {
    expect(leerFavoritos(null)).toEqual([]);
    expect(leerFavoritos('{no')).toEqual([]);
    expect(leerFavoritos('{"a":1}')).toEqual([]);
    const buena = fav('pl-1', 2300);
    const malas = [
      null,
      7,
      buena,
      { ...buena, id: 'x', ruta: 'javascript:alert(1)' },
      { ...buena, id: 'y', ruta: '//otro.mx/gasolineras/a/b/c/' },
      { ...buena, id: 'z', nombre: 3 },
    ];
    expect(leerFavoritos(JSON.stringify([buena, ...malas]))).toEqual([buena]);
    const raro = { ...buena, fecha: 5, precios: { regular: ['23', 0, [], null], premium: 1 } };
    expect(leerFavoritos(JSON.stringify([raro]))).toEqual([{ ...buena, fecha: null, precios: {} }]);
  });
});

describe('actualizar', () => {
  it('toca solo los del municipio pedido y marca la que ya no viene', () => {
    const otra = fav('pl-9', 2500, { ruta: '/gasolineras/jalisco/zapopan/pl-9/' });
    const lista = [fav('pl-1', 2300), fav('pl-2', 2400), otra];
    const nueva = { ...lista[0]!, precios: { regular: [2280, 0, [], 2300] as never } };
    const r = actualizar(lista, rutaPrecios(lista[0]!.ruta), {
      fecha: '2026-12-24',
      estaciones: [
        { id: nueva.id, nombre: 'Nombre nuevo', ruta: nueva.ruta, precios: nueva.precios },
      ],
    });
    expect(r[0]).toMatchObject({ nombre: 'Nombre nuevo', lugar: 'Tijuana', fecha: '2026-12-24' });
    expect(r[1]).toEqual({ ...lista[1], fuera: true });
    expect(r[2]).toBe(otra);
  });

  it('una marcada como fuera regresa si vuelve a venir', () => {
    const f = fav('pl-1', 2300, { fuera: true });
    const { id, nombre, ruta, precios } = f;
    const r = actualizar([f], rutaPrecios(ruta), {
      fecha: '2026-12-24',
      estaciones: [{ id, nombre, ruta, precios }],
    });
    expect(r[0]!.fuera).toBeUndefined();
  });
});

describe('escribir desde la página', () => {
  const [a, b, c] = [fav('pl-1', 2300), fav('pl-2', 2400), fav('pl-3', 2500)];
  const a2 = fav('pl-1', 2280);
  it('no borra lo que se guardó en otra pestaña ni revive lo que se quitó', () => {
    expect(combinar([a, c], [a2, b])).toEqual([a2, c]);
  });
  it('quita y recupera la que se toca', () => {
    expect(combinar([a, b], [a, b], { id: 'pl-1', guardada: false })).toEqual([b]);
    expect(combinar([b], [a, b], { id: 'pl-1', guardada: true })).toEqual([b, a]);
  });
});

it('la fecha va una vez si es la misma, y por renglón si difiere', () => {
  expect(fechaComun([fav('pl-1', 1), fav('pl-2', 2)])).toBe('2026-12-23');
  expect(fechaComun([fav('pl-1', 1), fav('pl-2', 2, { fecha: '2026-12-22' })])).toBeNull();
});

it('el cambio se dice solo si hay contra qué comparar', () => {
  expect(textoCambio([2280, 0, [], 2300])).toBe('Bajó $0.20 contra el dato anterior');
  expect(textoCambio([2310, 0, [], 2300])).toBe('Subió $0.10 contra el dato anterior');
  expect(textoCambio([2300, 0, [], 2300])).toBe('Igual que el dato anterior');
  expect(textoCambio([2300, 0, [], null])).toBeNull();
});

it('ordena de la más barata a la más cara, con las dudosas y las sin precio al final', () => {
  const dudosa = fav('pl-3', null, { precios: { regular: [1, 1, ['⚠ Dudoso'], null] } });
  const lista = [fav('pl-1', 2400), dudosa, fav('pl-2', 2300), fav('pl-4', null)];
  expect(ordenar(lista, 'regular').map((f) => f.id)).toEqual(['pl-2', 'pl-1', 'pl-3', 'pl-4']);
});

describe('tu ahorro', () => {
  const [barata, media, cara] = [fav('pl-1', 2300), fav('pl-2', 2350), fav('pl-3', 2400)];
  it('compara la más barata con la más cara', () => {
    expect(ahorro([cara, barata, media], 'regular')).toEqual({
      barata,
      cara,
      centavos: 100,
      fecha: '2026-12-23',
    });
  });
  it('no dice nada con menos de dos comparables o sin diferencia', () => {
    expect(ahorro([], 'regular')).toBeNull();
    expect(ahorro([barata], 'regular')).toBeNull();
    expect(ahorro([barata, fav('pl-4', null)], 'regular')).toBeNull();
    expect(ahorro([barata, cara], 'diesel')).toBeNull();
    expect(ahorro([barata, fav('pl-4', 2300)], 'regular')).toBeNull();
  });
  it('un precio dudoso o fuera del dato no entra; uno arriba del tope sí (RN-02)', () => {
    const con = (id: string, centavos: number, rango: 0 | 1, avisos: string[]) =>
      fav(id, null, { precios: { regular: [centavos, rango, avisos, null] } });
    const lista = [
      barata,
      cara,
      con('pl-5', 1000, 1, ['⚠ Dudoso']),
      con('pl-6', 1900, 0, ['⚠ Cambio brusco']),
      fav('pl-7', 2000, { fuera: true }),
    ];
    expect(ahorro(lista, 'regular')?.centavos).toBe(100);
    const tope = con('pl-8', 2600, 0, ['Arriba del tope']);
    expect(ahorro([...lista, tope], 'regular')?.centavos).toBe(300);
  });
  it('solo compara precios del mismo día, el más reciente', () => {
    const vieja = fav('pl-9', 2000, { fecha: '2026-12-22' });
    expect(ahorro([vieja, barata, cara], 'regular')?.centavos).toBe(100);
    expect(ahorro([vieja, barata], 'regular')).toBeNull();
    expect(
      ahorro([fav('a', 1, { fecha: null }), fav('b', 2, { fecha: null })], 'regular'),
    ).toBeNull();
  });
});

it('dos del ahorro con el mismo nombre se distinguen por municipio o por permiso', () => {
  const con = (id: string, centavos: number, lugar: string, nombre = 'Gasolinera Juárez 1') =>
    fav(id, centavos, { nombre, lugar });
  const nombres = (a: Favorito, b: Favorito) => nombresAhorro(ahorro([a, b], 'regular')!);
  const barata = con('pl-1-exp-es-2015', 2300, 'Tijuana');
  expect(nombres(barata, con('pl-2-exp-es-2015', 2400, 'Tecate'))).toEqual([
    'Gasolinera Juárez 1 (Tijuana)',
    'Gasolinera Juárez 1 (Tecate)',
  ]);
  expect(nombres(barata, con('cne-pl-486-exp-es-2025', 2400, 'Tijuana'))).toEqual([
    'Gasolinera Juárez 1 (permiso 1)',
    'Gasolinera Juárez 1 (permiso 486)',
  ]);
  expect(nombres(barata, con('pl-3-exp-es-2015', 2400, 'Tijuana', 'Otra'))).toEqual([
    'Gasolinera Juárez 1',
    'Otra',
  ]);
});

describe('precios del municipio', () => {
  const db = abrirSqlite(':memory:');
  aplicarMigraciones(db, 'migrations');
  db.exec(`
    INSERT INTO entidades VALUES ('02', 'Baja California', 'baja-california');
    INSERT INTO municipios VALUES ('02004', '02', '004', 'Tijuana', 'tijuana');
    INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada)
      VALUES ('2026-12-22', 'a', 'b', 'cargada', 1, 1, 0, 0, 'x'), ('2026-12-23', 'c', 'd', 'cargada', 1, 1, 0, 0, 'x');
    INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada, baja, banderas) VALUES
      (1, 'PL/1/EXP/ES/2015', 'EMPRESA INVENTADA', 32.5, -117, '02', '004', '2026-12-01', '2026-12-01', NULL, ''),
      (2, 'PL/2/EXP/ES/2015', 'EMPRESA INVENTADA', 32.5, -117, '02', '004', '2026-12-01', '2026-12-01', '2026-12-10', '');
    INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES
      (1, 'regular', 2280, '2026-12-23', 'FUERA_DE_RANGO'), (1, 'premium', 2500, '2026-12-20', ''),
      (1, 'diesel', 2600, '2026-12-23', ''), (2, 'regular', 2000, '2026-12-01', '');
    INSERT INTO periodos_precio VALUES (1, 'regular', '2026-12-10', '2026-12-23', 2300),
      (1, 'premium', '2026-12-10', '2026-12-20', 2400);
  `);
  const leer = (m: string) => leerPreciosMunicipio(d1Binding(db) as never, 'baja-california', m);

  it('trae el precio anterior: cambió hoy, no cambió, y sin nada contra qué comparar', async () => {
    const r = (await leer('tijuana'))!;
    expect(r.fecha).toBe('2026-12-23');
    expect(r.estaciones).toHaveLength(1);
    expect(r.estaciones[0]).toMatchObject({
      id: 'pl-1-exp-es-2015',
      precios: { regular: [2280, 1, ['⚠ Dudoso'], 2300], premium: [2500, 0, [], 2500] },
    });
    expect(r.estaciones[0]!.precios.diesel![3]).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/INVENTADA/);
    // Lo que manda el servidor es lo que el teléfono acepta guardar.
    const f = { ...r.estaciones[0]!, lugar: 'Tijuana', fecha: r.fecha };
    expect(leerFavoritos(JSON.stringify([f]))).toEqual([f]);
  });

  it('a media ingesta el cambio ya se compara, aunque el día no esté cerrado', async () => {
    db.exec(`UPDATE periodos_precio SET hasta = '2026-12-24' WHERE producto = 'premium';
      UPDATE precios_actuales SET desde = '2026-12-24', centavos = 2450 WHERE producto = 'premium'`);
    const r = (await leer('tijuana'))!;
    expect(r.estaciones[0]!.precios.premium).toEqual([2450, 0, [], 2400]);
  });

  it('con el permiso repetido manda la de menor place_id, como en la ficha', async () => {
    // La repetida es más barata: la lista del municipio la trae primero.
    db.exec(`INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada, baja, banderas)
        VALUES (3, 'PL/1/EXP/ES/2015', 'EMPRESA INVENTADA', 32.5, -117, '02', '004', '2026-12-01', '2026-12-01', NULL, '');
      INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (3, 'regular', 2100, '2026-12-01', '')`);
    const r = (await leer('tijuana'))!;
    expect(r.estaciones).toHaveLength(1);
    expect(r.estaciones[0]!.precios.regular![0]).toBe(2280);
  });

  it('un municipio que no existe: null', async () => {
    expect(await leer('nada')).toBeNull();
  });
});

it.each(['/favoritos/', '/privacidad/'])('%s, fija, lleva las cabeceras del Worker', (ruta) => {
  // Solo su bloque: hasta la siguiente ruta.
  const bloque = readFileSync('public/_headers', 'utf8').split(`${ruta}*\n`)[1]!.split('\n/')[0]!;
  for (const [nombre, valor] of Object.entries(cabecerasDe(ruta, true)))
    expect(`${bloque}\n`).toContain(`  ${nombre}: ${valor}\n`);
});
