import { mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOBLES, EXCLUIDAS, INVERTIDOS } from '../../scripts/casetas/correcciones';
import { fallasDe, porQueNo, sentidoRoto } from '../../scripts/casetas/freno';
import { Caminos, type Tramo } from '../../scripts/casetas/grafo';
import { sumarPeaje, type Plaza } from '../../scripts/casetas/peaje';
import { leerRed } from '../../scripts/casetas/red';
import { CIUDADES, porTierra } from '../../src/lib/casetas/ciudades';
import { rutaEntre, type TablaRutas } from '../../src/lib/casetas/rutas';
import tabla from '../../src/lib/casetas/rutas.json';
import parametros from '../../config/parametros.json';

const plaza = (id: number, entrada = false, nombre = `P${id}`): Plaza => ({
  ...{ id, nombre, entrada, seccion: 'A - B' },
});
const tarifas = new Map<number, Map<number, number>>([
  [1, new Map([[1, 100]])],
  [2, new Map([[2, 50]])],
  // Salida cerrada: solo cobra según la entrada 10 o la 11.
  [20, new Map([[10, 80], [11, 30]])], // prettier-ignore
  // Mixta: con la entrada 10 cobra distinto que sola.
  [30, new Map([[30, 90], [10, 60]])], // prettier-ignore
  // Devuelve parte de lo pagado en la 1, que es abierta.
  [40, new Map([[1, -25]])],
]);

describe('sumarPeaje', () => {
  const suma = (...ids: Plaza[]) => sumarPeaje(ids, tarifas);
  it('suma las abiertas', () => expect(suma(plaza(1), plaza(2))).toBe(150));
  it('en la salida cobra según la entrada, que no cuesta', () => {
    expect(suma(plaza(10, true), plaza(20))).toBe(80);
    expect(suma(plaza(11, true), plaza(20))).toBe(30);
  });
  it('usa la entrada más reciente', () =>
    expect(suma(plaza(10, true), plaza(20), plaza(11, true), plaza(20))).toBe(110));
  it('la mixta cobra por el par si lo hay y si no, sola', () => {
    expect(suma(plaza(10, true), plaza(30))).toBe(60);
    expect(suma(plaza(30))).toBe(90);
  });
  it('resta la devolución aunque la otra caseta sea abierta', () =>
    expect(suma(plaza(1), plaza(2), plaza(40))).toBe(125));
  it('dos cobros seguidos de la misma plaza y sección son uno, el mayor', () => {
    expect(suma(plaza(1, false, 'Tehuacán'), plaza(2, false, 'Tehuacán'))).toBe(100);
    expect(suma(plaza(2, false, 'Tehuacán'), plaza(1, false, 'Tehuacán'))).toBe(100);
    expect(suma(plaza(1, false, 'Tehuacán'), plaza(20 + 10), plaza(1, false, 'Tehuacán'))).toBe(
      290,
    );
    const otra = { ...plaza(2, false, 'Tehuacán'), seccion: 'B - C' };
    expect(suma(plaza(1, false, 'Tehuacán'), otra)).toBe(150);
  });
  it('sin tarifa que aplique no inventa: nulo', () => {
    expect(suma(plaza(20))).toBeNull();
    expect(suma(plaza(99))).toBeNull();
  });
});

describe('Caminos', () => {
  const tramo = (id: number, a: number, b: number, peso: number, unSentido = true): Tramo => ({
    ...{ id, a, b, peso, unSentido },
  });
  const ids = (c: Caminos, a: number, b: number) => c.desde(a).hasta(b);

  it('toma el camino de menor peso y respeta el sentido', () => {
    const c = new Caminos(4, [tramo(1, 0, 1, 5), tramo(2, 1, 3, 5), tramo(3, 0, 2, 1), tramo(4, 3, 2, 1)], []); // prettier-ignore
    expect(ids(c, 0, 3)).toEqual([1, 2]);
    expect(ids(c, 3, 0)).toBeNull();
  });
  it('un tramo de dos sentidos se recorre al revés, y entre dos paralelos va por el menor', () => {
    const c = new Caminos(2, [tramo(1, 0, 1, 5, false), tramo(2, 0, 1, 3)], []);
    expect(ids(c, 0, 1)).toEqual([2]);
    expect(ids(c, 1, 0)).toEqual([1]);
  });
  it('no hace una maniobra prohibida, pero los demás giros del cruce siguen', () => {
    const tramos = [tramo(1, 0, 1, 1), tramo(2, 1, 2, 1), tramo(3, 1, 3, 1), tramo(4, 3, 2, 9), tramo(5, 4, 1, 1)]; // prettier-ignore
    const c = new Caminos(5, tramos, [{ cruce: 1, de: 1, a: 2 }]);
    expect(ids(c, 0, 2)).toEqual([1, 3, 4]);
    expect(ids(c, 4, 2)).toEqual([5, 2]);
  });
  it('llega a un destino que está en un cruce con maniobra prohibida', () => {
    const c = new Caminos(3, [tramo(1, 0, 1, 1), tramo(2, 1, 2, 1)], [{ cruce: 1, de: 1, a: 2 }]);
    expect(ids(c, 0, 1)).toEqual([1]);
    expect(ids(c, 1, 2)).toEqual([2]);
  });
});

describe('el freno', () => {
  const n = {
    CASETAS_RODEO_MAX: 4,
    CASETAS_HOLGURA_KM: 20,
    VIAJE_CASETAS_MAX: 20000,
    CASETAS_SENTIDO_MAX_PCT: 10,
    CASETAS_SENTIDO_MAX_MIN: 20,
    CASETAS_CAMINO_MAX_KM: 3,
    VIAJE_KM_MAX: 9999,
  };
  it('deja pasar una ruta normal y detiene las dudosas', () => {
    expect(porQueNo({ km: 206, recta: 180, pesos: 226 }, n)).toBeNull();
    expect(porQueNo(null, n)).toBe('sin ruta');
    expect(porQueNo({ km: 206, recta: 180, pesos: null }, n)).toBe('caseta sin tarifa');
    expect(porQueNo({ km: 206, recta: 180, pesos: -5 }, n)).toMatch(/casetas/);
    expect(porQueNo({ km: 206, recta: 180, pesos: 20001 }, n)).toMatch(/casetas/);
    expect(porQueNo({ km: 500, recta: 100, pesos: 0 }, n)).toMatch(/rodeo/);
    // Más corta que la línea recta, salvo lo que cada ciudad se recorre hasta su cruce.
    expect(porQueNo({ km: 95, recta: 100, pesos: 0 }, n)).toBeNull();
    expect(porQueNo({ km: 90, recta: 100, pesos: 0 }, n)).toMatch(/línea recta/);
    expect(porQueNo({ km: 0.2, recta: 0.1, pesos: 0 }, n)).toMatch(/línea recta/);
    expect(porQueNo({ km: 10000, recta: 9000, pesos: 0 }, n)).toMatch(/de más/);
    expect(porQueNo({ km: 206, recta: 180, pesos: NaN }, n)).toMatch(/casetas/);
    expect(porQueNo({ km: NaN, recta: 180, pesos: 0 }, n)).not.toBeNull();
  });
  it('avisa cuando el regreso tarda mucho más que la ida', () => {
    expect(sentidoRoto(298, 351, n)).toBe(true);
    expect(sentidoRoto(351, 298, n)).toBe(true);
    // Un viaje largo con velocidades distintas por sentido, y uno corto.
    expect(sentidoRoto(1958, 1931, n)).toBe(false);
    expect(sentidoRoto(30, 38, n)).toBe(false);
  });
  it('con los parámetros del sitio detiene el rodeo de Ensenada a Tecate', () => {
    expect(sentidoRoto(115.1, 101.3, parametros)).toBe(true);
    // Subir a la sierra es más lento que bajar: no es un error.
    expect(sentidoRoto(111, 104, parametros)).toBe(false);
  });
  it('revisa cada ruta, su regreso y la suma de los dos', () => {
    const bien = { km: 206, recta: 180, minutos: 130, pesos: 226 };
    expect(fallasDe({ a_b: bien, b_a: bien }, n)).toEqual([]);
    expect(fallasDe({ a_b: bien, b_a: null }, n)).toEqual(['b_a: sin ruta']);
    expect(fallasDe({ a_b: bien, b_a: { ...bien, minutos: 200 } }, n)).toHaveLength(2);
    const cara = { ...bien, pesos: 10001 };
    expect(fallasDe({ a_b: cara, b_a: cara }, n)[0]).toMatch(/ida y vuelta/);
  });
});

describe('leerRed', () => {
  // Una red mínima con el formato del INEGI: 1 → 2 → 3 en línea, la caseta 9 en el primer tramo.
  const gpkg = () => {
    const ruta = join(mkdtempSync(join(tmpdir(), 'red-')), 'red.gpkg');
    const db = new DatabaseSync(ruta);
    const cabeza = Buffer.from([0x47, 0x50, 0, 1, 0, 0, 0, 0]);
    // Los arreglos tipados van en el orden de bytes de la máquina: little endian, como el archivo.
    const num = (...v: number[]) => Buffer.from(Float64Array.from(v).buffer);
    const ent = (...v: number[]) => Buffer.from(Uint32Array.from(v).buffer);
    const punto = (x: number, y: number) =>
      Buffer.concat([cabeza, Buffer.from([1]), ent(1), num(x, y)]);
    const linea = (...v: number[]) =>
      Buffer.concat([cabeza, Buffer.from([1]), ent(2, v.length / 2), num(...v)]);
    db.exec(`CREATE TABLE union_p (ID_UNION, geom);
      CREATE TABLE tarifas (ID_PLAZA, ID_PLAZA_E, T_AUTO, FECHA_ACT);
      CREATE TABLE plaza_cobro (ID_PLAZA, NOMBRE, SECCION, FUNCIONAL, geom);
      CREATE TABLE maniobra_prohibida (ID_UNION, ID_RED1, ID_RED2, ID_RED3);
      CREATE TABLE red_vial (fid INTEGER PRIMARY KEY, ID_RED, TIPO_VIAL, COND_PAV, CIRCULA, VELOCIDAD,
        UNION_INI, UNION_FIN, LONGITUD, ESTATUS, CONDICION, geom);
      CREATE VIRTUAL TABLE rtree_red_vial_geom USING rtree(id, minx, maxx, miny, maxy);`);
    for (const i of [1, 2, 3]) db.prepare('INSERT INTO union_p VALUES (?, ?)').run(i, punto(i / 100, 20)); // prettier-ignore
    db.exec(`INSERT INTO tarifas VALUES (9, 9, 50, '2023-09-18'), (300, 300, 57, '2017-02-21')`);
    for (const [id, x] of [[9, 0.015], [300, 0.025]] as const) // prettier-ignore
      db.prepare('INSERT INTO plaza_cobro VALUES (?, ?, ?, ?, ?)').run(id, 'P', 'S', 'N/A', punto(x, 20)); // prettier-ignore
    const tramo = (id: number, a: number, b: number, tipo = 'Carretera') => {
      db.prepare(
        `INSERT INTO red_vial VALUES (?, ?, ?, 'Con pavimento', 'Un sentido', '60', ?, ?, 1000, 'Habilitado', 'En operación', ?)`,
      ).run(id, id, tipo, a, b, linea(a / 100, 20, b / 100, 20));
      const [x, y] = [Math.min(a, b) / 100, Math.max(a, b) / 100];
      db.prepare('INSERT INTO rtree_red_vial_geom VALUES (?, ?, ?, 20, 20)').run(id, x, y);
    };
    tramo(51, 1, 2);
    tramo(52, 3, 2);
    tramo(53, 1, 3, 'Peatonal');
    db.close();
    return ruta;
  };
  const pesos = { RUTA_MINUTO_PESOS: 10, RUTA_TERRACERIA: 4 };
  it('engancha la caseta, deja fuera la excluida y voltea el tramo mal dibujado', () => {
    const red = leerRed(gpkg(), pesos, { excluidas: new Map([[300, '']]), invertidos: new Map([[52, '']]), dobles: new Map([[51, '']]) }, 1); // prettier-ignore
    expect([...red.plazas]).toEqual([[51, [{ id: 9, nombre: 'P', seccion: 'S', entrada: false }]]]);
    // Un minuto de camino a 10 pesos, más la caseta. La peatonal no entra.
    expect(red.tramos.map((t) => [t.id, t.a, t.b, t.peso])).toEqual([
      [51, 0, 1, 60],
      [52, 1, 2, 10],
    ]);
    expect(red.anio.get(9)).toBe(2023);
    expect(red.tramos.map((t) => t.unSentido)).toEqual([false, true]);
    expect(new Caminos(3, red.tramos, red.maniobras).desde(0).hasta(2)).toEqual([51, 52]);
  });
  it('se detiene si una caseta no cae en un tramo', () => {
    const nada = { excluidas: new Map(), invertidos: new Map(), dobles: new Map() };
    expect(() => leerRed(gpkg(), pesos, nada, -1)).toThrow(/no está en un tramo/);
  });
  it('cada corrección dice su motivo', () => {
    expect([...EXCLUIDAS.keys()]).toEqual([300, 301, 302]);
    for (const motivo of [...EXCLUIDAS.values(), ...INVERTIDOS.values(), ...DOBLES.values()])
      expect(motivo.length).toBeGreaterThan(20);
  });
});

it('las ciudades: llaves únicas, dentro de México y sin repetir nombre en un estado', () => {
  expect(CIUDADES).toHaveLength(118);
  expect(new Set(CIUDADES.map((c) => c.ent + c.nombre)).size).toBe(CIUDADES.length);
  expect(new Set(CIUDADES.map((c) => c.slug)).size).toBe(CIUDADES.length);
  for (const c of CIUDADES) {
    expect(c.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(c.ent).toMatch(/^(0[1-9]|[12]\d|3[0-2])$/);
    expect(c.lat > parametros.MEXICO_LAT_MIN && c.lat < parametros.MEXICO_LAT_MAX).toBe(true);
    expect(c.lon > parametros.MEXICO_LON_MIN && c.lon < parametros.MEXICO_LON_MAX).toBe(true);
  }
});

describe('la tabla publicada', () => {
  const datos = tabla as TablaRutas;
  it('dice desde qué año una tarifa no es vieja, con el parámetro del sitio', () =>
    expect(datos.tarifasDesde).toBe(datos.edicion - parametros.CASETAS_TARIFA_ANIOS));
  it('de Ensenada a Tecate no da el rodeo por la autopista', () => {
    const [ida, regreso] = [
      rutaEntre(datos, 'ensenada', 'tecate')!,
      rutaEntre(datos, 'tecate', 'ensenada')!,
    ];
    expect(Math.abs(ida.km - regreso.km)).toBeLessThanOrEqual(2);
  });
  it('trae las mismas ciudades, en el mismo orden que las listas de la página', () =>
    expect(datos.ciudades).toEqual(CIUDADES.map((c) => c.slug)));
  it('tiene ruta entre todas las que se unen por tierra, y solo entre ellas', () => {
    for (const a of CIUDADES)
      for (const b of CIUDADES)
        expect(rutaEntre(datos, a.slug, b.slug) !== null, `${a.slug} a ${b.slug}`).toBe(
          a !== b && porTierra(a.ent, b.ent),
        );
  });
  it('da los kilómetros, las casetas y si alguna tarifa es vieja', () => {
    const mini: TablaRutas = {
      ...{ fuente: '', edicion: 2026, tarifasDesde: 2025, ciudades: ['a', 'b'] },
      km: [[null, 10], [12, null]], // prettier-ignore
      pesos: [[null, 50], [0, null]], // prettier-ignore
      viejas: ['01', '00'],
    };
    expect(rutaEntre(mini, 'a', 'b')).toEqual({ km: 10, pesos: 50, vieja: true });
    expect(rutaEntre(mini, 'b', 'a')).toEqual({ km: 12, pesos: 0, vieja: false });
    expect(rutaEntre(mini, 'a', 'a')).toBeNull();
    expect(rutaEntre(mini, 'a', 'z')).toBeNull();
  });
  // Cotejadas a mano el 2027-01-01 con las tarifas de CAPUFE y con la API del INEGI.
  it('no cobra de más donde la red trae dos cabinas de la misma plaza', () => {
    expect(rutaEntre(datos, 'merida', 'chetumal')!.km).toBeLessThan(400);
    expect(rutaEntre(datos, 'guadalajara', 'aguascalientes')!.pesos).toBe(641);
    expect(rutaEntre(datos, 'ciudad-de-mexico', 'puebla')!.pesos).toBe(226);
  });
});
