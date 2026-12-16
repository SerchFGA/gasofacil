// Ayudantes de prueba: shapefiles sintéticos (polígonos y .dbf) y el .prj real del INEGI.

// El .prj de 00mun.shp del Marco Geoestadístico Integrado 2025, tal cual.
export const PRJ_INEGI =
  'PROJCS["MEXICO_ITRF_2008_LCC",GEOGCS["GCS_ITRF_2008",DATUM["D_ITRF_2008",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Lambert_Conformal_Conic"],PARAMETER["False_Easting",2500000.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",-102.0],PARAMETER["Standard_Parallel_1",17.5],PARAMETER["Standard_Parallel_2",29.5],PARAMETER["Latitude_Of_Origin",12.0],UNIT["Meter",1.0]]';

// Un registro es una lista de anillos; un anillo, una lista de puntos [x, y] cerrada.
export type Anillo = [number, number][];
export const cuadro = (x0: number, y0: number, lado: number): Anillo => [
  [x0, y0],
  [x0, y0 + lado],
  [x0 + lado, y0 + lado],
  [x0 + lado, y0],
  [x0, y0],
];

export function construirShp(registros: Anillo[][]): Uint8Array {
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

export function construirDbf(campos: [string, number][], filas: string[][]): Uint8Array {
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
