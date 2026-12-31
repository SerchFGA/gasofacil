// La marca de cada estación (RF-013). Dos fuentes: los sitios de las marcas y, donde no hay, el
// nombre comercial del DENUE contra una lista cerrada. Sin Pemex: su letrero se quedó en muchas que
// ya cambiaron de marca (medido el 2026-12-30). Del nombre del DENUE solo sale la marca.
import { distanciaM } from '../directorio/emparejar.ts';

export interface Punto {
  lat: number;
  lon: number;
}
export type ConMarca = Punto & { marca: string | null };

/** El id es el de la guía de facturación y el de la página. */
const PATRONES: Record<string, string> = {
  g500: 'G ?500',
  'oxxo-gas': 'OXXO ?GAS',
  bp: 'BP',
  valero: 'VALERO',
  'petro-seven': 'PETRO ?(?:7|SEVEN)',
  repsol: 'REPSOL',
  shell: 'SHELL',
  mobil: '(?:EXXON ?)?MOBIL',
  rendichicas: 'RENDI ?CHICAS',
  arco: 'ARCO',
  orsan: 'ORSAN',
  gulf: 'GULF',
};
// Al principio o después de una palabra genérica: «Valero» también es un apellido.
const GENERICA =
  '(?:GASOLINERI?AS?|ESTACION|ESTACIONES|ESTACION DE SERVICIO|ESTACIONES DE SERVICIO|GRUPO)';
const REGLAS = Object.entries(PATRONES).map(
  ([id, p]) =>
    [id, new RegExp(`(?:^|\\b${GENERICA} )${p}(?= |$)`), new RegExp(`(?:^| )${p}(?= |$)`)] as const,
);

export function marcaDelNombre(nombre: string): string | null {
  const t = nombre
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  // Nombrada en cualquier parte: con dos marcas no se escoge.
  const nombradas = REGLAS.filter(([, , suelta]) => suelta.test(t));
  const [unica] = nombradas;
  return nombradas.length === 1 && unica![1].test(t) ? unica![0] : null;
}

const CELDA = 0.01;
const llave = (p: Punto, di = 0, dj = 0) =>
  `${Math.floor(p.lat / CELDA) + di}:${Math.floor(p.lon / CELDA) + dj}`;
function rejilla<T extends Punto>(puntos: readonly T[]) {
  const celdas = Map.groupBy(puntos, (p) => llave(p));
  /** Las más cercanas a la tolerancia o menos: más de una solo si empatan. */
  return (c: Punto, tolerancia: number): T[] => {
    let mejor = tolerancia;
    let empate: T[] = [];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const p of celdas.get(llave(c, di, dj)) ?? []) {
          const d = distanciaM(c.lat, c.lon, p.lat, p.lon);
          if (d > mejor) continue;
          empate = d === mejor ? [...empate, p] : [p];
          mejor = d;
        }
    return empate;
  };
}

/** Vecino mutuo más cercano: la marca es de la estación solo si las dos se escogen entre sí. */
export function identificar(
  estaciones: readonly (Punto & { id: string })[],
  sitios: readonly ConMarca[],
  denue: readonly ConMarca[],
  tolerancia: number,
): Record<string, string> {
  const estacionDe = rejilla(estaciones);
  const fuentes = [rejilla(sitios), rejilla(denue)];
  const r: Record<string, string> = {};
  for (const e of estaciones)
    for (const cerca of fuentes) {
      const vecinas = cerca(e, tolerancia);
      const marcas = new Set(vecinas.map((v) => v.marca));
      const [marca] = marcas;
      if (marcas.size !== 1 || !marca) continue;
      const vuelta = estacionDe(vecinas[0]!, tolerancia);
      if (vuelta.length !== 1 || vuelta[0] !== e) continue;
      r[e.id] = marca;
      break;
    }
  return r;
}
