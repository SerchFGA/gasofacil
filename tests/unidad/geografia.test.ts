// T-008: municipio de cada estación por punto en polígono contra el Marco Geoestadístico del
// INEGI. Los polígonos de estas pruebas son sintéticos; la medición con los 2,478 municipios
// reales corre en local con scripts/geografia/medir.ts.
import { describe, expect, it } from 'vitest';
import { leerPrj, proyectarLcc, type ParametrosLcc } from '../../scripts/geografia/lcc.ts';
import { codificacionDeCpg, leerDbf, leerShp } from '../../scripts/geografia/shp.ts';
import { crearIndice, ubicar } from '../../scripts/geografia/municipios.ts';

// El .prj de 00mun.shp del Marco Geoestadístico Integrado 2025, tal cual.
const PRJ_INEGI =
  'PROJCS["MEXICO_ITRF_2008_LCC",GEOGCS["GCS_ITRF_2008",DATUM["D_ITRF_2008",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Lambert_Conformal_Conic"],PARAMETER["False_Easting",2500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-102.0],PARAMETER["Standard_Parallel_1",17.5],PARAMETER["Standard_Parallel_2",29.5],PARAMETER["Latitude_Of_Origin",12.0],UNIT["Meter",1.0]]';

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

// Un registro es una lista de anillos; un anillo, una lista de puntos [x, y] cerrada.
type Anillo = [number, number][];
const cuadro = (x0: number, y0: number, lado: number): Anillo => [
  [x0, y0],
  [x0, y0 + lado],
  [x0 + lado, y0 + lado],
  [x0 + lado, y0],
  [x0, y0],
];

function construirShp(registros: Anillo[][]): Uint8Array {
  const cuerpos = registros.map((anillos) => {
    const puntos = anillos.flat();
    const largo = 44 + 4 * anillos.length + 16 * puntos.length;
    const b = new DataView(new ArrayBuffer(largo));
    const xs = puntos.map((p) => p[0]);
    const ys = puntos.map((p) => p[1]);
    b.setInt32(0, 5, true);
    [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].forEach((v, i) =>
      b.setFloat64(4 + 8 * i, v, true),
    );
    b.setInt32(36, anillos.length, true);
    b.setInt32(40, puntos.length, true);
    let inicio = 0;
    anillos.forEach((a, i) => {
      b.setInt32(44 + 4 * i, inicio, true);
      inicio += a.length;
    });
    puntos.forEach(([x, y], i) => {
      const o = 44 + 4 * anillos.length + 16 * i;
      b.setFloat64(o, x, true);
      b.setFloat64(o + 8, y, true);
    });
    return new Uint8Array(b.buffer);
  });
  const total = 100 + cuerpos.reduce((n, c) => n + 8 + c.length, 0);
  const salida = new Uint8Array(total);
  const v = new DataView(salida.buffer);
  v.setInt32(0, 9994, false);
  v.setInt32(24, total / 2, false);
  v.setInt32(28, 1000, true);
  v.setInt32(32, 5, true);
  let o = 100;
  cuerpos.forEach((c, i) => {
    v.setInt32(o, i + 1, false);
    v.setInt32(o + 4, c.length / 2, false);
    salida.set(c, o + 8);
    o += 8 + c.length;
  });
  return salida;
}

function construirDbf(campos: [string, number][], filas: string[][]): Uint8Array {
  const largoRegistro = 1 + campos.reduce((n, [, l]) => n + l, 0);
  const cabecera = 32 + 32 * campos.length + 1;
  const salida = new Uint8Array(cabecera + largoRegistro * filas.length + 1);
  const v = new DataView(salida.buffer);
  v.setUint8(0, 3);
  v.setUint32(4, filas.length, true);
  v.setUint16(8, cabecera, true);
  v.setUint16(10, largoRegistro, true);
  campos.forEach(([nombre, largo], i) => {
    const o = 32 + 32 * i;
    [...nombre].forEach((c, j) => (salida[o + j] = c.charCodeAt(0)));
    salida[o + 11] = 'C'.charCodeAt(0);
    salida[o + 16] = largo;
  });
  salida[cabecera - 1] = 0x0d;
  filas.forEach((fila, i) => {
    let o = cabecera + largoRegistro * i;
    salida[o++] = 0x20;
    fila.forEach((valor, j) => {
      const largo = campos[j]![1];
      // latin1: un byte por carácter, como el .cpg 88591 del INEGI.
      for (let k = 0; k < largo; k++) salida[o + k] = k < valor.length ? valor.charCodeAt(k) : 0x20;
      o += largo;
    });
  });
  salida[salida.length - 1] = 0x1a;
  return salida;
}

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
