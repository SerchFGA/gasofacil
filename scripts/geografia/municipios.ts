// Municipio de un punto (ya proyectado a los metros del Marco Geoestadístico). Primero el
// polígono que lo contiene; si ninguno lo contiene (costa, frontera, un error de captura), el
// más cercano dentro de la tolerancia, con su distancia para que quien lo use pueda marcarlo.
import type { Poligono } from './shp.ts';

export interface Municipio {
  cvegeo: string;
  cveEnt: string;
  cveMun: string;
}

export interface Ubicado extends Municipio {
  distancia: number; // 0 si el punto cae dentro; si no, metros al borde más cercano
}

interface Entrada extends Municipio {
  poligono: Poligono;
}

export type Indice = Entrada[];

export function crearIndice(poligonos: Poligono[], atributos: Record<string, string>[]): Indice {
  if (poligonos.length !== atributos.length)
    throw new Error(
      `El .shp trae ${poligonos.length} polígonos y el .dbf ${atributos.length} registros.`,
    );
  const vistos = new Set<string>();
  return poligonos.map((poligono, i) => {
    const a = atributos[i]!;
    const cvegeo = a.CVEGEO ?? '';
    if (
      !/^\d{5}$/.test(cvegeo) ||
      a.CVE_ENT !== cvegeo.slice(0, 2) ||
      a.CVE_MUN !== cvegeo.slice(2)
    )
      throw new Error(`Registro ${i + 1} del .dbf con claves inconsistentes.`);
    if (vistos.has(cvegeo)) throw new Error(`Clave ${cvegeo} repetida en el .dbf.`);
    vistos.add(cvegeo);
    return { cvegeo, cveEnt: a.CVE_ENT, cveMun: a.CVE_MUN, poligono };
  });
}

function contiene(p: Poligono, x: number, y: number): boolean {
  const [x0, y0, x1, y1] = p.caja;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  let dentro = false;
  for (const a of p.anillos) {
    for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) {
      const xi = a[i]!;
      const yi = a[i + 1]!;
      const xj = a[j]!;
      const yj = a[j + 1]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
    }
  }
  return dentro;
}

function distanciaAlBorde(p: Poligono, x: number, y: number): number {
  let minimo = Infinity;
  for (const a of p.anillos) {
    for (let i = 0; i + 3 < a.length; i += 2) {
      const ax = a[i]!;
      const ay = a[i + 1]!;
      const dx = a[i + 2]! - ax;
      const dy = a[i + 3]! - ay;
      const largo2 = dx * dx + dy * dy;
      const t =
        largo2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / largo2));
      minimo = Math.min(minimo, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
  }
  return minimo;
}

export function ubicar(indice: Indice, x: number, y: number, tolerancia: number): Ubicado | null {
  for (const e of indice)
    if (contiene(e.poligono, x, y))
      return { cvegeo: e.cvegeo, cveEnt: e.cveEnt, cveMun: e.cveMun, distancia: 0 };
  let mejor: Ubicado | null = null;
  for (const e of indice) {
    const [x0, y0, x1, y1] = e.poligono.caja;
    if (x < x0 - tolerancia || x > x1 + tolerancia || y < y0 - tolerancia || y > y1 + tolerancia)
      continue;
    const d = distanciaAlBorde(e.poligono, x, y);
    if (d <= tolerancia && (mejor === null || d < mejor.distancia))
      mejor = { cvegeo: e.cvegeo, cveEnt: e.cveEnt, cveMun: e.cveMun, distancia: d };
  }
  return mejor;
}
