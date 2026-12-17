// Emparejamiento de estaciones de la CNE con unidades del DENUE por vecino mutuo: la unidad más
// cercana a la estación, a la tolerancia o menos, y solo si esa estación es también la más cercana a
// la unidad. Así una estación no toma la dirección de la de enfrente. Solo compiten unidades y
// estaciones del mismo municipio: una estación de otro municipio más cerca no bloquea a la correcta
// (revisión del 2026-12-17). Se cuentan las estaciones que solo tenían unidades de otro municipio.
// Empates: la unidad que aparece antes en el extracto, y la estación con el place_id menor.
import type { UnidadDenue } from './extracto.ts';

export interface EstacionPunto {
  placeId: number;
  lat: number;
  lon: number;
  /** cve_ent || cve_mun, o null si la geografía no le asignó municipio. */
  mun: string | null;
}

export interface Par {
  unidad: UnidadDenue;
  distancia: number; // metros
}

const RADIO_TIERRA_M = 6_371_008.8;
const rad = (g: number) => (g * Math.PI) / 180;

/** Distancia en metros (haversine). */
export function distanciaM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * RADIO_TIERRA_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Celdas de 0.01 grados (unos 1,100 m de norte a sur y más de 900 m de este a oeste en México):
// con una tolerancia menor, basta revisar la celda y sus ocho vecinas.
const CELDA = 0.01;
const TOLERANCIA_MAX_M = 500;

class Rejilla<T extends { lat: number; lon: number }> {
  private celdas = new Map<string, number[]>();
  readonly puntos: readonly T[];
  // Sin propiedades de parámetro: Node corre este archivo quitando solo los tipos.
  constructor(puntos: readonly T[]) {
    this.puntos = puntos;
    puntos.forEach((p, i) => {
      const k = this.llave(Math.floor(p.lat / CELDA), Math.floor(p.lon / CELDA));
      const l = this.celdas.get(k);
      if (l) l.push(i);
      else this.celdas.set(k, [i]);
    });
  }
  private llave(i: number, j: number) {
    return `${i}:${j}`;
  }
  /** Índices a la tolerancia o menos, con su distancia. */
  cerca(lat: number, lon: number, tolerancia: number): { i: number; d: number }[] {
    const ci = Math.floor(lat / CELDA);
    const cj = Math.floor(lon / CELDA);
    const res: { i: number; d: number }[] = [];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const i of this.celdas.get(this.llave(ci + di, cj + dj)) ?? []) {
          const p = this.puntos[i]!;
          const d = distanciaM(lat, lon, p.lat, p.lon);
          if (d <= tolerancia) res.push({ i, d });
        }
    return res;
  }
}

export function emparejar(
  estaciones: readonly EstacionPunto[],
  unidades: readonly UnidadDenue[],
  toleranciaM: number,
): { pares: Map<number, Par>; descartadasPorMunicipio: number } {
  if (!(toleranciaM > 0 && toleranciaM <= TOLERANCIA_MAX_M))
    throw new Error(`La tolerancia de dirección debe estar entre 0 y ${TOLERANCIA_MAX_M} m.`);
  const ordenadas = [...estaciones].sort((a, b) => a.placeId - b.placeId);
  const rejUnidades = new Rejilla(unidades);
  const rejEstaciones = new Rejilla(ordenadas);
  // La más cercana; en empate, el índice menor (unidad: orden del extracto; estación: place_id).
  const mejor = (l: { i: number; d: number }[]) =>
    l.reduce<{ i: number; d: number } | null>(
      (m, x) => (m === null || x.d < m.d || (x.d === m.d && x.i < m.i) ? x : m),
      null,
    );
  const pares = new Map<number, Par>();
  let descartadasPorMunicipio = 0;
  const munDe = (x: UnidadDenue) => x.cveEnt + x.cveMun;
  ordenadas.forEach((e, ie) => {
    const cerca = rejUnidades.cerca(e.lat, e.lon, toleranciaM);
    const mismas = cerca.filter((x) => munDe(unidades[x.i]!) === e.mun);
    if (cerca.length > 0 && mismas.length === 0) descartadasPorMunicipio++;
    const u = mejor(mismas);
    if (!u) return;
    const unidad = unidades[u.i]!;
    const vuelta = mejor(
      rejEstaciones
        .cerca(unidad.lat, unidad.lon, toleranciaM)
        .filter((x) => ordenadas[x.i]!.mun === munDe(unidad)),
    );
    if (vuelta?.i !== ie) return;
    pares.set(e.placeId, { unidad, distancia: u.d });
  });
  return { pares, descartadasPorMunicipio };
}
