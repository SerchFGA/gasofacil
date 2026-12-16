// T-008: municipio de cada estación por punto en polígono contra el Marco Geoestadístico del
// INEGI. Los polígonos de estas pruebas son sintéticos; la medición con los 2,478 municipios
// reales corre en local con scripts/geografia/medir.ts.
import { describe, expect, it } from 'vitest';
import { leerPrj, proyectarLcc, type ParametrosLcc } from '../../scripts/geografia/lcc.ts';
import { codificacionDeCpg, leerDbf, leerShp } from '../../scripts/geografia/shp.ts';
import { crearIndice, ubicar } from '../../scripts/geografia/municipios.ts';
import { construirDbf, construirShp, cuadro, PRJ_INEGI } from './apoyo/shapefile.ts';

const PIE_US = 1200 / 3937;
const gms = (g: number, m: number) => g + m / 60;

describe('proyectarLcc', () => {
  it('reproduce el ejemplo de la nota 7-2 de EPSG (LCC 2SP, Clarke 1866, Texas)', () => {
    const p: ParametrosLcc = {
      a: 6378206.4,
      inversaAplanamiento: 294.9786982,
      latOrigen: gms(27, 50),
      lonCentral: -99,
      paralelo1: gms(28, 23),
      paralelo2: gms(30, 17),
      falsoEste: 2_000_000 * PIE_US,
      falsoNorte: 0,
    };
    const [x, y] = proyectarLcc(-96, gms(28, 30), p);
    expect(x).toBeCloseTo(2_963_503.91 * PIE_US, 1);
    expect(y).toBeCloseTo(254_759.8 * PIE_US, 1);
  });

  it('rechaza coordenadas fuera de rango o que no son números (x e y invertidos, NaN)', () => {
    const p = leerPrj(PRJ_INEGI);
    expect(() => proyectarLcc(19.43, -99.13, p)).toThrow(RangeError);
    expect(() => proyectarLcc(Number.NaN, 19, p)).toThrow(RangeError);
    expect(() => proyectarLcc(-200, 19, p)).toThrow(RangeError);
  });

  it('manda el origen del INEGI a su falso este y falso norte', () => {
    const [x, y] = proyectarLcc(-102, 12, leerPrj(PRJ_INEGI));
    expect(x).toBeCloseTo(2_500_000, 3);
    expect(y).toBeCloseTo(0, 3);
  });
});

describe('leerPrj', () => {
  it('lee elipsoide y parámetros del .prj del INEGI', () => {
    expect(leerPrj(PRJ_INEGI)).toEqual({
      a: 6378137,
      inversaAplanamiento: 298.257222101,
      latOrigen: 12,
      lonCentral: -102,
      paralelo1: 17.5,
      paralelo2: 29.5,
      falsoEste: 2_500_000,
      falsoNorte: 0,
    });
  });
  it('rechaza una proyección que no es Lambert ni en metros', () => {
    expect(() => leerPrj(PRJ_INEGI.replace('Lambert_Conformal_Conic', 'Mercator'))).toThrow(
      /Lambert/,
    );
    expect(() => leerPrj(PRJ_INEGI.replace('UNIT["Meter",1.0]', 'UNIT["Foot",0.3048]'))).toThrow(
      /metros/,
    );
  });
});

describe('leerShp', () => {
  it('lee polígonos con varios anillos y su caja', () => {
    const shp = construirShp([[cuadro(0, 0, 10)], [cuadro(0, 0, 10), cuadro(3, 3, 2)]]);
    const poligonos = leerShp(shp);
    expect(poligonos).toHaveLength(2);
    expect(poligonos[0]!.caja).toEqual([0, 0, 10, 10]);
    expect(poligonos[1]!.anillos).toHaveLength(2);
    expect(Array.from(poligonos[1]!.anillos[1]!.slice(0, 2))).toEqual([3, 3]);
  });
  it('rechaza un archivo que no es shapefile de polígonos', () => {
    const shp = construirShp([[cuadro(0, 0, 1)]]);
    new DataView(shp.buffer).setInt32(32, 1, true);
    expect(() => leerShp(shp)).toThrow(/polígonos/);
    expect(() => leerShp(new Uint8Array(50))).toThrow(/shapefile/);
  });
});

describe('leerDbf', () => {
  it('lee campos de texto en latin1 y quita el relleno', () => {
    const dbf = construirDbf(
      [
        ['CVEGEO', 5],
        ['NOMGEO', 20],
      ],
      [
        ['09010', 'Álvaro Obregón'],
        ['31050', 'Mérida'],
      ],
    );
    expect(leerDbf(dbf)).toEqual([
      { CVEGEO: '09010', NOMGEO: 'Álvaro Obregón' },
      { CVEGEO: '31050', NOMGEO: 'Mérida' },
    ]);
  });
});

describe('leerDbf, casos de borde', () => {
  it('quita el relleno NUL además del de espacios', () => {
    const dbf = construirDbf([['NOMGEO', 8]], [['Colima']]);
    dbf[dbf.length - 2] = 0; // el último byte del campo, NUL en vez de espacio
    expect(leerDbf(dbf)).toEqual([{ NOMGEO: 'Colima' }]);
  });
  it('falla ante un registro borrado: desalinearía el .dbf con el .shp', () => {
    const dbf = construirDbf([['CVEGEO', 5]], [['01001'], ['01002']]);
    dbf[32 + 32 + 1] = 0x2a; // marca de borrado del primer registro
    expect(() => leerDbf(dbf)).toThrow(/borrado/);
  });
});

describe('codificacionDeCpg', () => {
  it('traduce el .cpg del INEGI y UTF-8, y rechaza lo desconocido', () => {
    expect(codificacionDeCpg('88591')).toBe('latin1');
    expect(codificacionDeCpg('ISO-8859-1\n')).toBe('latin1');
    expect(codificacionDeCpg('UTF-8')).toBe('utf-8');
    expect(() => codificacionDeCpg('1252x')).toThrow(/1252x/);
  });
});

describe('ubicar', () => {
  // Tres municipios: A cuadrado con un hueco (el hueco es B, un enclave), C en dos partes.
  const shp = construirShp([
    [cuadro(0, 0, 100), cuadro(40, 40, 20)],
    [cuadro(40, 40, 20)],
    [cuadro(200, 0, 50), cuadro(400, 0, 50)],
  ]);
  const atributos = [
    { CVEGEO: '01001', CVE_ENT: '01', CVE_MUN: '001', NOMGEO: 'A' },
    { CVEGEO: '01002', CVE_ENT: '01', CVE_MUN: '002', NOMGEO: 'B' },
    { CVEGEO: '02001', CVE_ENT: '02', CVE_MUN: '001', NOMGEO: 'C' },
  ];
  const indice = crearIndice(leerShp(shp), atributos);

  it('encuentra el municipio que contiene el punto', () => {
    expect(ubicar(indice, 10, 10, 0)).toEqual({
      cvegeo: '01001',
      cveEnt: '01',
      cveMun: '001',
      distancia: 0,
    });
  });
  it('un punto en el hueco no es del municipio que lo rodea, sino del enclave', () => {
    expect(ubicar(indice, 50, 50, 0)?.cvegeo).toBe('01002');
  });
  it('encuentra la segunda parte de un municipio de varias partes (una isla)', () => {
    expect(ubicar(indice, 420, 20, 0)?.cvegeo).toBe('02001');
  });
  it('fuera de todo polígono y lejos: null', () => {
    expect(ubicar(indice, 1000, 1000, 50)).toBeNull();
  });
  it('fuera pero dentro de la tolerancia: el más cercano, con su distancia', () => {
    expect(ubicar(indice, 105, 50, 10)).toMatchObject({ cvegeo: '01001', distancia: 5 });
    expect(ubicar(indice, 175, 20, 30)).toMatchObject({ cvegeo: '02001', distancia: 25 });
  });
  it('con dos candidatos dentro de la tolerancia gana el más cercano', () => {
    // A queda a 75 y C a 25: los dos caben en 100.
    expect(ubicar(indice, 175, 20, 100)).toMatchObject({ cvegeo: '02001', distancia: 25 });
    expect(ubicar(indice, 125, 20, 100)).toMatchObject({ cvegeo: '01001', distancia: 25 });
  });
  it('fuera y más allá de la tolerancia: null', () => {
    expect(ubicar(indice, 105, 50, 4)).toBeNull();
  });
  it('un punto sobre la arista que comparten dos municipios no queda sin municipio', () => {
    // x = 40 es borde común de A (que lo rodea) y del enclave B.
    expect(['01001', '01002']).toContain(ubicar(indice, 40, 50, 0)?.cvegeo);
    // Sobre el borde exterior de A, sin vecino: es de A, a distancia 0.
    expect(ubicar(indice, 0, 50, 0)).toMatchObject({ cvegeo: '01001', distancia: 0 });
    expect(ubicar(indice, 100, 100, 0)).toMatchObject({ cvegeo: '01001', distancia: 0 });
  });
  it('rechaza claves repetidas en el catálogo', () => {
    const repetidos = atributos.map((a) => ({ ...a, CVEGEO: '01001', CVE_MUN: '001' }));
    expect(() => crearIndice(leerShp(shp), repetidos)).toThrow(/01001/);
  });
  it('rechaza atributos que no cuadran con los polígonos', () => {
    expect(() => crearIndice(leerShp(shp), atributos.slice(0, 2))).toThrow(/3.*2|2.*3/);
  });
});
