// Camino de menor peso sobre la red de carreteras, con sentidos y maniobras prohibidas (RF-019).

export interface Tramo {
  id: number;
  a: number;
  b: number;
  peso: number;
  /** Solo de `a` hacia `b`. */
  unSentido: boolean;
}
/** En `cruce` no se puede pasar del tramo `de` al tramo `a`. */
export interface Maniobra {
  cruce: number;
  de: number;
  a: number;
}

/**
 * Las maniobras se resuelven partiendo el cruce: quien llega por un tramo con giros prohibidos cae en
 * una copia del cruce que solo tiene las salidas permitidas.
 */
export class Caminos {
  private readonly inicio: Int32Array;
  private readonly hacia: Int32Array;
  private readonly peso: Float64Array;
  private readonly tramo: Int32Array;
  /** De cada copia, el cruce original. */
  private readonly original: number[] = [];
  private readonly copias = new Map<number, number[]>();
  private readonly nodos: number;

  constructor(n: number, tramos: Iterable<Tramo>, maniobras: Iterable<Maniobra>) {
    const prohibidas = new Map<number, Map<number, Set<number>>>();
    for (const m of maniobras) {
      const c = prohibidas.get(m.cruce) ?? new Map<number, Set<number>>();
      prohibidas.set(m.cruce, c.set(m.de, (c.get(m.de) ?? new Set()).add(m.a)));
    }
    const copia = new Map<string, number>();
    for (const [cruce, porTramo] of prohibidas)
      for (const de of porTramo.keys()) {
        const k = n + this.original.length;
        this.original.push(cruce);
        copia.set(`${cruce}/${de}`, k);
        this.copias.set(cruce, [...(this.copias.get(cruce) ?? []), k]);
      }
    this.nodos = n + this.original.length;

    const de: number[] = [];
    const a: number[] = [];
    const peso: number[] = [];
    const id: number[] = [];
    const arco = (t: Tramo, x: number, y: number) => {
      const llega = prohibidas.has(y) ? (copia.get(`${y}/${t.id}`) ?? y) : y;
      const pone = (desde: number) => {
        de.push(desde);
        a.push(llega);
        peso.push(t.peso);
        id.push(t.id);
      };
      pone(x);
      for (const [entro, sin] of prohibidas.get(x) ?? [])
        if (!sin.has(t.id)) pone(copia.get(`${x}/${entro}`)!);
    };
    for (const t of tramos) {
      arco(t, t.a, t.b);
      if (!t.unSentido) arco(t, t.b, t.a);
    }
    this.inicio = new Int32Array(this.nodos + 1);
    for (const x of de) this.inicio[x + 1]!++;
    for (let i = 0; i < this.nodos; i++) this.inicio[i + 1]! += this.inicio[i]!;
    const sigue = this.inicio.slice();
    this.hacia = new Int32Array(de.length);
    this.peso = new Float64Array(de.length);
    this.tramo = new Int32Array(de.length);
    for (let i = 0; i < de.length; i++) {
      const k = sigue[de[i]!]!++;
      this.hacia[k] = a[i]!;
      this.peso[k] = peso[i]!;
      this.tramo[k] = id[i]!;
    }
  }

  /** Dijkstra desde un cruce a toda la red. */
  desde(origen: number) {
    const { inicio, hacia, peso, tramo, nodos } = this;
    const costo = new Float64Array(nodos).fill(Infinity);
    const previo = new Int32Array(nodos).fill(-1);
    const por = new Int32Array(nodos);
    // Montículo binario con posiciones: cada cruce está una sola vez.
    const monte = new Int32Array(nodos);
    const lugar = new Int32Array(nodos).fill(-1);
    let largo = 0;
    const sube = (x: number, i: number) => {
      while (i > 0) {
        const p = (i - 1) >> 1;
        const y = monte[p]!;
        if (costo[y]! <= costo[x]!) break;
        monte[i] = y;
        lugar[y] = i;
        i = p;
      }
      monte[i] = x;
      lugar[x] = i;
    };
    costo[origen] = 0;
    sube(origen, largo++);
    while (largo > 0) {
      const x = monte[0]!;
      const ultimo = monte[--largo]!;
      let i = 0;
      for (;;) {
        let h = 2 * i + 1;
        if (h >= largo) break;
        if (h + 1 < largo && costo[monte[h + 1]!]! < costo[monte[h]!]!) h++;
        if (costo[monte[h]!]! >= costo[ultimo]!) break;
        monte[i] = monte[h]!;
        lugar[monte[i]!] = i;
        i = h;
      }
      monte[i] = ultimo;
      lugar[ultimo] = i;
      for (let k = inicio[x]!; k < inicio[x + 1]!; k++) {
        const y = hacia[k]!;
        const c = costo[x]! + peso[k]!;
        if (c >= costo[y]!) continue;
        const nuevo = costo[y] === Infinity;
        costo[y] = c;
        previo[y] = x;
        por[y] = tramo[k]!;
        sube(y, nuevo ? largo++ : lugar[y]!);
      }
    }
    return {
      llega: (x: number) => costo[x]! < Infinity,
      /** Los tramos en orden, o `null` si no hay camino. */
      hasta: (destino: number): number[] | null => {
        let x = destino;
        for (const c of this.copias.get(destino) ?? []) if (costo[c]! < costo[x]!) x = c;
        if (costo[x] === Infinity) return null;
        const camino: number[] = [];
        for (; previo[x] !== -1; x = previo[x]!) camino.push(por[x]!);
        return camino.reverse();
      },
    };
  }
}
