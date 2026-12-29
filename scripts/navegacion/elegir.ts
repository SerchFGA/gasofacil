// El punto al que mandan los mapas (RF-004). El de la CNE a veces cae al otro lado de una barda o de
// un canal. Contra un testigo imparcial, OpenStreetMap le gana solo en cerca del 60% de los casos
// (medido el 2026-12-29), así que solo se le hace caso cuando el DENUE lo respalda: dos de tres.
import { distanciaM } from '../directorio/emparejar.ts';

export interface Punto {
  lat: number;
  lon: number;
}
export interface UmbralesNavegacion {
  /** Sin otra estación ni otra gasolinera a esta distancia: si la hay, puede ser la de enfrente. */
  NAVEGACION_AISLADA_M: number;
  /** Lo que se puede mover el pin: menos no se nota y más es otro lugar. */
  NAVEGACION_MIN_M: number;
  NAVEGACION_MAX_M: number;
  /** Radio donde se busca la única unidad del DENUE, desde el punto medio para no favorecer a nadie. */
  NAVEGACION_TESTIGO_M: number;
  /** Lo más lejos que puede quedar el DENUE del punto de OpenStreetMap para decir que coinciden. */
  NAVEGACION_ACUERDO_M: number;
  /** Un nodo a esta distancia de un polígono es la misma gasolinera dibujada dos veces. */
  NAVEGACION_REPETIDO_M: number;
  /** Cuánto más cerca de OpenStreetMap que de la CNE tiene que estar el DENUE. */
  NAVEGACION_VENTAJA_M: number;
}

// Celdas de 0.01 grados: más de 900 m en México, mayores que cualquier radio de aquí.
const CELDA = 0.01;
class Rejilla {
  private celdas = new Map<string, Punto[]>();
  constructor(puntos: readonly Punto[]) {
    for (const p of puntos) {
      const k = `${Math.floor(p.lat / CELDA)}:${Math.floor(p.lon / CELDA)}`;
      const l = this.celdas.get(k);
      if (l) l.push(p);
      else this.celdas.set(k, [p]);
    }
  }
  cerca(c: Punto, radio: number): Punto[] {
    const [i, j] = [Math.floor(c.lat / CELDA), Math.floor(c.lon / CELDA)];
    const r: Punto[] = [];
    for (let di = -1; di <= 1; di++)
      for (let dj = -1; dj <= 1; dj++)
        for (const p of this.celdas.get(`${i + di}:${j + dj}`) ?? [])
          if (distancia(c, p) <= radio) r.push(p);
    return r;
  }
}
const distancia = (a: Punto, b: Punto) => distanciaM(a.lat, a.lon, b.lat, b.lon);

interface ElementoOsm {
  type: string;
  lat?: number;
  lon?: number;
  center?: Punto;
  tags?: Record<string, string>;
}
/** Los puntos de una respuesta de Overpass. Solo coordenadas: ni nombres ni operadores. */
export function leerOsm(
  respuesta: { elements: ElementoOsm[] },
  u: Pick<UmbralesNavegacion, 'NAVEGACION_REPETIDO_M'>,
): Punto[] {
  const areas: Punto[] = [];
  const nodos: Punto[] = [];
  for (const e of respuesta.elements) {
    const t = e.tags ?? {};
    if (t.access === 'private' || t.access === 'no' || t.disused === 'yes' || t.abandoned === 'yes')
      continue;
    // Copiada del INEGI: junto al DENUE sería la misma fuente contada dos veces.
    if (/INEGI|DENUE/i.test(t.source ?? '')) continue;
    const p = e.center ?? e;
    if (p.lat === undefined || p.lon === undefined) continue;
    (e.type === 'node' ? nodos : areas).push({ lat: p.lat, lon: p.lon });
  }
  const rejilla = new Rejilla(areas);
  return [...areas, ...nodos.filter((n) => rejilla.cerca(n, u.NAVEGACION_REPETIDO_M).length === 0)];
}

export function elegirPuntos(
  fuentes: { cne: Punto[]; osm: Punto[]; denue: Punto[] },
  u: UmbralesNavegacion,
): { cne: Punto; osm: Punto }[] {
  const cne = new Rejilla(fuentes.cne);
  const osm = new Rejilla(fuentes.osm);
  const denue = new Rejilla(fuentes.denue);
  return fuentes.cne.flatMap((e) => {
    const [o, ...otras] = osm.cerca(e, u.NAVEGACION_AISLADA_M);
    if (!o || otras.length > 0) return [];
    if (cne.cerca(e, u.NAVEGACION_AISLADA_M).length !== 1) return [];
    if (cne.cerca(o, u.NAVEGACION_AISLADA_M).length !== 1) return [];
    const movida = distancia(e, o);
    if (movida < u.NAVEGACION_MIN_M || movida > u.NAVEGACION_MAX_M) return [];
    const medio = { lat: (e.lat + o.lat) / 2, lon: (e.lon + o.lon) / 2 };
    const testigos = denue.cerca(medio, u.NAVEGACION_TESTIGO_M);
    if (testigos.length !== 1) return [];
    const acuerdo = distancia(o, testigos[0]!);
    if (acuerdo > u.NAVEGACION_ACUERDO_M) return [];
    const ventaja = distancia(e, testigos[0]!) - acuerdo;
    return ventaja >= u.NAVEGACION_VENTAJA_M ? [{ cne: e, osm: o }] : [];
  });
}
