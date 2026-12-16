// Proyección Cónica Conforme de Lambert con dos paralelos (EPSG 9802), la del Marco
// Geoestadístico del INEGI. Solo hace falta la directa: las estaciones vienen en grados y los
// polígonos en metros, así que se proyecta el punto y no los 2,478 municipios.

export interface ParametrosLcc {
  a: number; // semieje mayor, en metros
  inversaAplanamiento: number;
  latOrigen: number; // grados
  lonCentral: number;
  paralelo1: number;
  paralelo2: number;
  falsoEste: number; // metros
  falsoNorte: number;
}

const RAD = Math.PI / 180;

export function proyectarLcc(lon: number, lat: number, p: ParametrosLcc): [number, number] {
  // Un x e y invertidos o un valor no numérico darían NaN, que no cae en ningún polígono pero
  // los recorre todos: mejor fallar aquí.
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) >= 90 || Math.abs(lon) > 180)
    throw new RangeError(`Coordenadas fuera de rango: ${lon}, ${lat}.`);
  const f = 1 / p.inversaAplanamiento;
  const e = Math.sqrt(2 * f - f * f);
  const m = (fi: number) => Math.cos(fi) / Math.sqrt(1 - (e * Math.sin(fi)) ** 2);
  const t = (fi: number) =>
    Math.tan(Math.PI / 4 - fi / 2) / ((1 - e * Math.sin(fi)) / (1 + e * Math.sin(fi))) ** (e / 2);
  const fi1 = p.paralelo1 * RAD;
  const fi2 = p.paralelo2 * RAD;
  const n = (Math.log(m(fi1)) - Math.log(m(fi2))) / (Math.log(t(fi1)) - Math.log(t(fi2)));
  const F = m(fi1) / (n * t(fi1) ** n);
  const r = (fi: number) => p.a * F * t(fi) ** n;
  const rOrigen = r(p.latOrigen * RAD);
  const rho = r(lat * RAD);
  const theta = n * (lon - p.lonCentral) * RAD;
  return [p.falsoEste + rho * Math.sin(theta), p.falsoNorte + rOrigen - rho * Math.cos(theta)];
}

// Lee los parámetros del .prj (WKT de ESRI) que acompaña al shapefile, para no copiarlos a mano.
export function leerPrj(wkt: string): ParametrosLcc {
  if (!/PROJECTION\["Lambert_Conformal_Conic(_2SP)?"\]/.test(wkt))
    throw new Error('El .prj no es una proyección Lambert Conformal Conic.');
  if (!/UNIT\["Meter",1(\.0+)?\]\]$/.test(wkt.trim()))
    throw new Error('El .prj no está en metros.');
  const esferoide = /SPHEROID\["[^"]*",([-\d.]+),([-\d.]+)\]/.exec(wkt);
  if (!esferoide) throw new Error('El .prj no trae esferoide.');
  const parametro = (nombre: string) => {
    const r = new RegExp(`PARAMETER\\["${nombre}",([-\\d.]+)\\]`).exec(wkt);
    if (!r) throw new Error(`El .prj no trae ${nombre}.`);
    return Number(r[1]);
  };
  return {
    a: Number(esferoide[1]),
    inversaAplanamiento: Number(esferoide[2]),
    latOrigen: parametro('Latitude_Of_Origin'),
    lonCentral: parametro('Central_Meridian'),
    paralelo1: parametro('Standard_Parallel_1'),
    paralelo2: parametro('Standard_Parallel_2'),
    falsoEste: parametro('False_Easting'),
    falsoNorte: parametro('False_Northing'),
  };
}
