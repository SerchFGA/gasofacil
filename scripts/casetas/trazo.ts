// Dibujo de las rutas para el mapa (T-021, RF-020). Guardar las trece mil líneas no cabe en un celular:
// se guarda una sola red de carreteras simplificada y, por ciudad de salida, el árbol de sus caminos.
// Es un dibujo para ubicarse, no sirve para navegar.
import type { Trazos } from '../../src/lib/casetas/trazos.ts';

type Punto = [x: number, y: number];

/** Lado de la cuadrícula en unidades del mapa (una son unos 5 km): une los dos cuerpos de la autopista. */
const CELDA = 0.4;
/** Cuánto se puede apartar la línea simplificada, en unidades del mapa. */
const TOLERANCIA = 0.12;

/** Douglas-Peucker. */
export function simplificar(l: Punto[], tolerancia: number): Punto[] {
  if (l.length < 3) return l;
  const [a, b] = [l[0]!, l.at(-1)!];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const largo = Math.hypot(dx, dy);
  let [mayor, donde] = [0, 0];
  for (let i = 1; i < l.length - 1; i++) {
    const [x, y] = [l[i]![0] - a[0], l[i]![1] - a[1]];
    const d = largo > 0 ? Math.abs(dy * x - dx * y) / largo : Math.hypot(x, y);
    if (d > mayor) [mayor, donde] = [d, i];
  }
  return mayor > tolerancia
    ? [
        ...simplificar(l.slice(0, donde + 1), tolerancia).slice(0, -1),
        ...simplificar(l.slice(donde), tolerancia),
      ]
    : [a, b];
}

/** Reúne los caminos de todas las parejas y arma el archivo que baja el teléfono. */
export class Dibujo {
  private readonly celdas = new Map<string, number>();
  private readonly suma: [x: number, y: number, n: number][] = [];
  private readonly caminos: { de: number; a: number; celdas: number[] }[] = [];
  private readonly ciudades: number[];
  private readonly arcosDe = new Map<string, number[]>();

  constructor(ciudades: Punto[]) {
    this.ciudades = ciudades.map((p) => this.celda(p));
  }

  private celda([x, y]: Punto): number {
    const llave = `${Math.floor(x / CELDA)},${Math.floor(y / CELDA)}`;
    let c = this.celdas.get(llave);
    if (c === undefined) {
      c = this.suma.length;
      this.celdas.set(llave, c);
      this.suma.push([0, 0, 0]);
    }
    const s = this.suma[c]!;
    s[0] += x;
    s[1] += y;
    s[2]++;
    return c;
  }

  agregar(de: number, a: number, linea: Iterable<Punto>) {
    const camino = [this.ciudades[de]!];
    const visto = new Map([[camino[0]!, 0]]);
    const pasa = (c: number) => {
      const antes = visto.get(c);
      if (antes === undefined) {
        visto.set(c, camino.length);
        camino.push(c);
        return;
      }
      // Una vuelta de entronque regresa a la misma celda: se corta.
      for (const x of camino.splice(antes + 1)) visto.delete(x);
    };
    for (const p of linea) pasa(this.celda(p));
    pasa(this.ciudades[a]!);
    this.caminos.push({ de, a, celdas: camino });
  }

  /** Los arcos de una pareja, de la llegada a la salida, para `exactos`. Después de `armar`. */
  exacto(de: number, a: number): number[] {
    return this.arcosDe.get(`${de}_${a}`)!;
  }

  armar(): Trazos {
    const lugar = this.suma.map(([x, y, n]): Punto => [x / n, y / n]);
    const vecinas = new Map<number, Set<number>>();
    const une = (x: number, y: number) =>
      vecinas.set(x, (vecinas.get(x) ?? new Set<number>()).add(y));
    for (const { celdas } of this.caminos)
      for (let i = 1; i < celdas.length; i++) {
        une(celdas[i - 1]!, celdas[i]!);
        une(celdas[i]!, celdas[i - 1]!);
      }
    const esCiudad = new Set(this.ciudades);
    const esCruce = (c: number) => esCiudad.has(c) || vecinas.get(c)!.size !== 2;

    const decimas = (n: number) => Math.round(n * 10);
    const cruces = new Map<number, number>();
    const puntos: number[] = [];
    const cruce = (c: number) => {
      const k = cruces.get(c) ?? cruces.size;
      if (k === cruces.size) {
        cruces.set(c, k);
        puntos.push(decimas(lugar[c]![0]), decimas(lugar[c]![1]));
      }
      return k;
    };
    const ciudades = this.ciudades.map(cruce);
    const arcos: number[][] = [];
    const incidentes: number[][] = [];
    const conocidos = new Map<string, number>();
    const arco = (celdas: number[]) => {
      const llave = celdas.join();
      const ya = conocidos.get(llave);
      if (ya !== undefined) return ya;
      const k = arcos.length;
      conocidos.set(llave, k);
      conocidos.set(celdas.toReversed().join(), k);
      const [a, b] = [cruce(celdas[0]!), cruce(celdas.at(-1)!)];
      const dentro = simplificar(
        celdas.map((c) => lugar[c]!),
        TOLERANCIA,
      ).slice(1, -1);
      const salto: number[] = [];
      let [x, y] = [puntos[2 * a]!, puntos[2 * a + 1]!];
      for (const p of dentro) {
        const [px, py] = [decimas(p[0]), decimas(p[1])];
        salto.push(px - x, py - y);
        [x, y] = [px, py];
      }
      arcos.push([a, b, ...salto]);
      for (const c of [a, b]) (incidentes[c] ??= []).push(k);
      return k;
    };

    /** Por ciudad de salida: en cada cruce, por cuál arco se llegó. */
    const llegada = this.ciudades.map(() => new Map<number, number>());
    for (const { de, a, celdas } of this.caminos) {
      const arbol = llegada[de]!;
      const suyos: number[] = [];
      let desde = 0;
      for (let i = 1; i < celdas.length; i++) {
        if (!esCruce(celdas[i]!)) continue;
        const k = arco(celdas.slice(desde, i + 1));
        suyos.unshift(k);
        const fin = cruce(celdas[i]!);
        // El primero que llega manda: cada cruce nuevo cuelga de uno que ya está, así que no hay vueltas.
        if (fin !== ciudades[de] && !arbol.has(fin)) arbol.set(fin, k);
        desde = i;
      }
      this.arcosDe.set(`${de}_${a}`, suyos);
    }
    return {
      puntos,
      ciudades,
      arcos,
      arboles: llegada.map((arbol) =>
        Array.from({ length: cruces.size }, (_, c) => {
          const k = arbol.get(c);
          return k === undefined ? '.' : incidentes[c]!.indexOf(k).toString(36);
        }).join(''),
      ),
      exactos: {},
    };
  }
}

/** Qué tan lejos queda la línea dibujada del punto más apartado del camino, en unidades del mapa. */
export function separacion(camino: Punto[], dibujo: Punto[]): number {
  let mayor = 0;
  for (const [x, y] of camino) {
    let menor = Infinity;
    for (let i = 1; i < dibujo.length && menor > mayor; i++) {
      const [ax, ay] = dibujo[i - 1]!;
      const [dx, dy] = [dibujo[i]![0] - ax, dibujo[i]![1] - ay];
      const s = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
      const t = Math.min(1, Math.max(0, s));
      menor = Math.min(menor, Math.hypot(ax + t * dx - x, ay + t * dy - y));
    }
    mayor = Math.max(mayor, menor);
  }
  return mayor;
}
