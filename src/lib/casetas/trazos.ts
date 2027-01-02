// Línea de una ruta para dibujarla sobre el mapa de estados (T-021, RF-020). La red la arma
// scripts/casetas/trazo.ts. Corre en el servidor y en el teléfono.

export interface Trazos {
  /** x, y de cada cruce, en décimas de unidad del mapa. */
  puntos: number[];
  /** El cruce de cada ciudad, en el orden de ciudades.json. */
  ciudades: number[];
  /** Cruce, cruce y los saltos x, y de los puntos entre ellos. */
  arcos: number[][];
  /** Por ciudad de salida, un carácter por cruce: cuál de sus arcos lleva de regreso a ella. */
  arboles: string[];
  /**
   * Parejas que el árbol llevaría por otro camino («de_a», en índices): sus arcos, de la llegada a la
   * salida. Pasa cuando dos caminos comparten una celda sin tocarse.
   */
  exactos: Record<string, number[]>;
}

export function trazoEntre(t: Trazos, de: number, a: number): [number, number][] | null {
  const [inicio, fin] = [t.ciudades[de], t.ciudades[a]];
  const arbol = t.arboles[de];
  if (inicio === undefined || fin === undefined || !arbol || de === a) return null;
  const incidentes: number[][] = [];
  for (const [k, arco] of t.arcos.entries())
    for (const c of [arco[0]!, arco[1]!]) (incidentes[c] ??= []).push(k);
  const exacto = t.exactos[`${de}_${a}`];
  const linea: [number, number][] = [];
  let c = fin;
  // Cada vuelta se acerca a la salida; el tope solo protege de un archivo roto.
  for (let pasos = 0; c !== inicio; pasos++) {
    const arco = t.arcos[(exacto ? exacto[pasos] : incidentes[c]?.[parseInt(arbol[c]!, 36)]) ?? -1];
    if (!arco || (arco[0] !== c && arco[1] !== c) || pasos > t.arcos.length) return null;
    const puntos: [number, number][] = [[t.puntos[2 * arco[0]!]!, t.puntos[2 * arco[0]! + 1]!]];
    for (let i = 2; i < arco.length; i += 2) {
      const [x, y] = puntos.at(-1)!;
      puntos.push([x + arco[i]!, y + arco[i + 1]!]);
    }
    puntos.push([t.puntos[2 * arco[1]!]!, t.puntos[2 * arco[1]! + 1]!]);
    if (arco[1] !== c) puntos.reverse();
    // `puntos` termina en `c`, que ya está en la línea.
    linea.unshift(...(linea.length > 0 ? puntos.slice(0, -1) : puntos));
    c = arco[1] === c ? arco[0]! : arco[1]!;
  }
  return linea.map(([x, y]) => [x / 10, y / 10]);
}
