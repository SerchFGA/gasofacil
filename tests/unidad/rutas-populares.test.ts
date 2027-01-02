// Las rutas con página, su dibujo y la cuenta (T-021, RF-020).
import { describe, expect, it } from 'vitest';
import { cobrosDe, sumarPeaje } from '../../scripts/casetas/peaje';
import { nombreCaseta } from '../../scripts/casetas/correcciones';
import { Dibujo, separacion, simplificar } from '../../scripts/casetas/trazo';
import { CIUDADES, porTierra } from '../../src/lib/casetas/ciudades';
import tabla from '../../src/lib/casetas/rutas.json';
import { trazoEntre } from '../../src/lib/casetas/trazos';
import trazos from '../../src/lib/casetas/trazos.json';
import { enMapa, MAPA_ALTO, MAPA_ANCHO } from '../../src/lib/mapa-estados';
import { dibujarRuta, parteGasolina, type Punto } from '../../src/lib/mapa-ruta';
import { duracion, rutaDe, RUTAS, rutasCercanas } from '../../src/lib/rutas';
import { descripcionRuta, tituloRuta } from '../../src/lib/seo/textos';

describe('cobrosDe', () => {
  const p = (id: number, entrada = false) => ({
    ...{ id, nombre: `P${id}`, seccion: 'A', entrada },
  });
  const tarifas = new Map([
    [1, new Map([[1, 100]])],
    [20, new Map([[10, 80]])],
  ]);
  it('dice cuánto cobra cada una, y la suma es la de siempre', () => {
    const ruta = [p(1), p(10, true), p(20)];
    expect(cobrosDe(ruta, tarifas)!.map((c) => [c.plaza.id, c.pesos])).toEqual([
      [1, 100],
      [10, 0],
      [20, 80],
    ]);
    expect(sumarPeaje(ruta, tarifas)).toBe(180);
  });
  it('sin casetas es cero y sin tarifa es nulo', () => {
    expect(sumarPeaje([], tarifas)).toBe(0);
    expect(cobrosDe([p(99)], tarifas)).toBeNull();
  });
});

it('nombreCaseta quita las claves de la red y no deja una sin nombre', () => {
  expect(nombreCaseta(5, 'No. 21 "Ojo de Agua"')).toBe('Ojo de Agua');
  expect(nombreCaseta(5, 'Palmillas (5)')).toBe('Palmillas');
  // Son dos plazas distintas: juntarlas con un solo nombre parecería un cobro repetido.
  expect(nombreCaseta(5, 'El Vainillo II')).toBe('El Vainillo II');
  expect(nombreCaseta(5, 'Cuerámaro Línea 8')).toBe('Cuerámaro');
  expect(nombreCaseta(5, 'Mérida - Cancún')).toBe('Mérida a Cancún');
  expect(nombreCaseta(1331, 'N/D')).toBe('San Marcos');
  expect(() => nombreCaseta(5, 'N/D')).toThrow();
});

describe('dibujo de las rutas', () => {
  const de = (a: string) => CIUDADES.findIndex((c) => c.slug === a);
  it('cada pareja unida por tierra tiene línea, de una ciudad a la otra', () => {
    for (const [i, a] of CIUDADES.entries())
      for (const [j, b] of CIUDADES.entries()) {
        const linea = trazoEntre(trazos, i, j);
        if (i === j || !porTierra(a.ent, b.ent)) {
          expect(linea, `${a.slug} ${b.slug}`).toBeNull();
          continue;
        }
        for (const [punta, c] of [
          [linea!.at(0)!, a],
          [linea!.at(-1)!, b],
        ] as const) {
          const [x, y] = enMapa(c.lat, c.lon);
          // Una unidad son unos 5 km.
          expect(Math.hypot(punta[0] - x, punta[1] - y)).toBeLessThan(1);
        }
      }
  }, 60_000);
  it('el largo de cada dibujo va con los kilómetros de la tabla', () => {
    // Una unidad en kilómetros a lo ancho y a lo alto, según la latitud.
    const alto = 111.2 / (enMapa(20, -100)[1] - enMapa(21, -100)[1]);
    const grado = enMapa(20, -99)[0] - enMapa(20, -100)[0];
    for (const [i, a] of CIUDADES.entries())
      for (const [j, b] of CIUDADES.entries()) {
        const linea = trazoEntre(trazos, i, j);
        if (!linea) continue;
        const ancho = (111.3 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)) / grado;
        const km = linea
          .slice(1)
          .reduce((s, [x, y], k) => s + Math.hypot((x - linea[k]![0]) * ancho, (y - linea[k]![1]) * alto), 0); // prettier-ignore
        const real = tabla.km[i]![j]!;
        // Más corto sí: en la sierra se pierden las curvas. Más largo sería otro camino, salvo los dos
        // cuadros de unos 2 km que puede agregar la cuadrícula en las puntas.
        const bien = km > real * 0.68 - 4 && km < real * 1.08 + 4;
        expect(bien, `${a.slug} ${b.slug}: ${km} contra ${real}`).toBe(true);
      }
  }, 60_000);
  it('una pareja con su propio camino no usa el del árbol', () => {
    const t = {
      puntos: [0, 0, 100, 0, 50, 50],
      ciudades: [0, 1],
      arcos: [[0, 1], [0, 2], [2, 1]], // prettier-ignore
      arboles: ['.0.', '0..'],
      exactos: {} as Record<string, number[]>,
    };
    expect(trazoEntre(t, 0, 1)).toEqual([[0, 0], [10, 0]]); // prettier-ignore
    t.exactos['0_1'] = [2, 1];
    expect(trazoEntre(t, 0, 1)).toEqual([[0, 0], [5, 5], [10, 0]]); // prettier-ignore
    // Un arco que no toca el cruce es un archivo roto.
    t.exactos['0_1'] = [1, 2];
    expect(trazoEntre(t, 0, 1)).toBeNull();
  });
  it('las ciudades caen dentro del mapa', () => {
    for (const c of CIUDADES) {
      const [x, y] = enMapa(c.lat, c.lon);
      expect(x > 0 && x < MAPA_ANCHO && y > 0 && y < MAPA_ALTO, c.slug).toBe(true);
    }
  });
  it('un archivo roto no se queda dando vueltas', () =>
    expect(
      trazoEntre({ puntos: [0, 0, 1, 1, 2, 2], ciudades: [0, 1], arcos: [[1, 2]], arboles: ['.00', '.'], exactos: {} }, 0, 1), // prettier-ignore
    ).toBeNull());
  it('une caminos que comparten tramo y corta las vueltas de un entronque', () => {
    const d = new Dibujo([
      [0, 0],
      [20, 0],
      [10, 10],
    ]);
    const recta = (hasta: number): Punto[] =>
      Array.from({ length: hasta * 2 }, (_, k): Punto => [k / 2, 0]);
    d.agregar(0, 1, [...recta(10), [10, 0], [10, 1], [11, 1], [10, 0], ...recta(20).slice(20)]);
    d.agregar(0, 2, [...recta(10), ...Array.from({ length: 20 }, (_, k): Punto => [10, k / 2])]);
    const t = d.armar();
    const uno = trazoEntre(t, 0, 1)!;
    expect(separacion(recta(20), uno)).toBeLessThan(0.3);
    expect(uno.every(([, y]) => y < 0.5)).toBe(true);
    expect(trazoEntre(t, 0, 2)!.at(-1)).toEqual([10, 10]);
    // No se agregó el regreso.
    expect(trazoEntre(t, 1, 0)).toBeNull();
  });
  it('simplificar deja las puntas y las esquinas', () =>
    expect(
      simplificar([[0, 0], [1, 0.01], [2, 0], [2, 1], [2, 2]], 0.1), // prettier-ignore
    ).toEqual([[0, 0], [2, 0], [2, 2]])); // prettier-ignore
  it('el cuadro encierra la línea y los nombres no salen del mapa', () => {
    for (const r of RUTAS) {
      const linea = trazoEntre(trazos, de(r.de.slug), de(r.a.slug))!;
      const d = dibujarRuta(linea);
      const [x, y, ancho, alto] = d.vista.split(' ').map(Number) as [
        number,
        number,
        number,
        number,
      ];
      for (const [px, py] of linea)
        expect(px > x && px < x + ancho && py > y && py < y + alto).toBe(true);
      // Ancho de letra aproximado, con holgura.
      [r.de, r.a].forEach((c, i) => {
        const l = d.letreros[i]!;
        const largo = c.nombre.length * d.letra * 0.62;
        const desde = l.ancla === 'start' ? l.x : l.ancla === 'end' ? l.x - largo : l.x - largo / 2;
        expect(desde, r.slug).toBeGreaterThan(x);
        expect(desde + largo, r.slug).toBeLessThan(x + ancho);
        expect(l.y - d.letra, r.slug).toBeGreaterThan(y);
        expect(l.y, r.slug).toBeLessThan(y + alto);
      });
    }
  });
  it('el nombre se pasa al otro lado si tapa el camino', () => {
    const linea = trazoEntre(trazos, de('ciudad-de-mexico'), de('cancun'))!;
    // El camino baja hacia Veracruz: el nombre de la capital va encima aunque quede más al sur.
    expect(dibujarRuta(linea).letreros[0].y).toBeLessThan(linea[0]![1]);
  });
  it('los dos nombres no se enciman en ninguna pareja de ciudades', () => {
    for (const [i, a] of CIUDADES.entries())
      for (const [j, b] of CIUDADES.entries()) {
        const linea = trazoEntre(trazos, i, j);
        if (!linea) continue;
        const d = dibujarRuta(linea);
        const [uno, dos] = [a, b].map((c, k) => {
          const l = d.letreros[k]!;
          const largo = c.nombre.length * d.letra * 0.62;
          const x = l.ancla === 'start' ? l.x : l.ancla === 'end' ? l.x - largo : l.x - largo / 2;
          return { x, hasta: x + largo, y: l.y };
        }) as [{ x: number; hasta: number; y: number }, { x: number; hasta: number; y: number }];
        const chocan =
          uno.x < dos.hasta && dos.x < uno.hasta && Math.abs(uno.y - dos.y) < d.letra * 0.9;
        expect(chocan, `${a.slug} ${b.slug}`).toBe(false);
      }
  }, 60_000);
  it('la parte de gasolina va de 0 a 100', () => {
    expect(parteGasolina(50, 200)).toBe(25);
    expect(parteGasolina(0, 0)).toBe(100);
  });
});

describe('rutas con página', () => {
  it('son veinte, sin repetir ni al revés', () => {
    expect(RUTAS).toHaveLength(20);
    const pares = RUTAS.map((r) => [r.de.slug, r.a.slug].sort().join());
    expect(new Set(pares).size).toBe(20);
  });
  it('las casetas suman lo que dice la tabla, en los dos sentidos', () => {
    for (const r of RUTAS)
      for (const c of [r.ida, r.regreso]) {
        expect(
          c.casetas.reduce((s, x) => s + x.pesos, 0),
          r.slug,
        ).toBe(c.pesos);
        expect(c.casetas.every((x) => x.pesos > 0 && x.anio > 2015 && x.nombre !== 'N/D')).toBe(
          true,
        );
        // Sin tráfico, entre 50 y 110 km por hora en promedio.
        const kmh = c.km / (c.minutos / 60);
        expect(kmh > 50 && kmh < 110, `${r.slug} ${kmh}`).toBe(true);
      }
  });
  it('avisa de tarifas viejas igual que la tabla', () => {
    for (const r of RUTAS)
      for (const c of [r.ida, r.regreso])
        if (c.casetas.some((x) => x.anio < tabla.tarifasDesde)) expect(c.vieja, r.slug).toBe(true);
  });
  it('la dirección al revés encuentra la misma ruta', () => {
    expect(rutaDe('ciudad-de-mexico-a-acapulco')).toMatchObject({ alReves: false });
    expect(rutaDe('acapulco-a-ciudad-de-mexico')).toMatchObject({
      ...{ alReves: true, ruta: { slug: 'ciudad-de-mexico-a-acapulco' } },
    });
    expect(rutaDe('acapulco-a-cancun')).toBeNull();
    expect(rutaDe('')).toBeNull();
  });
  it('siempre hay otras rutas que enlazar, salvo la que no comparte ciudad', () => {
    for (const r of RUTAS) expect(rutasCercanas(r, 5), r.slug).not.toContain(r);
    expect(rutasCercanas(RUTAS[0]!, 5)).toHaveLength(5);
  });
  it('textos: caben en Google y llevan la cifra', () => {
    for (const r of RUTAS) expect(tituloRuta(r.de.nombre, r.a.nombre).length).toBeLessThan(66);
    expect(new Set(RUTAS.map((r) => tituloRuta(r.de.nombre, r.a.nombre))).size).toBe(20);
    expect(
      descripcionRuta({ nombres: 'A a B', km: 1380, casetas: 1021, total: 177783, fecha: '2026-12-31' }), // prettier-ignore
    ).toBe(
      'A a B: 1,380 km y $1,021 de casetas en automóvil. Con gasolina, cerca de $1,778 al 31 de diciembre de 2026. Tarifa de cada caseta, mapa y regreso.',
    );
  });
  it('ninguna descripción pasa de 160 letras', () => {
    for (const r of RUTAS) {
      const nombres = `${r.de.nombre} a ${r.a.nombre}`;
      const d = { nombres, km: r.ida.km, casetas: r.ida.pesos, total: 999900, fecha: '2026-09-30' };
      expect(descripcionRuta(d).length, r.slug).toBeLessThanOrEqual(160);
    }
  });
  it('la página dice de cuándo son las tarifas: con otra edición se revisa ese texto', () =>
    expect(tabla.edicion).toBe(2026));
  it('duracion', () => {
    expect(duracion(243)).toBe('4 h 3 min');
    expect(duracion(120)).toBe('2 h');
    expect(duracion(45)).toBe('45 min');
  });
});
