// Las rutas con página (T-021, RF-020): dirección, kilómetros, casetas y dibujo, todo de la misma
// corrida de scripts/casetas/generar.ts. El precio de la gasolina lo pone cada página con el dato del día.
import { CIUDADES, type Ciudad } from './casetas/ciudades';
import { PARES } from './casetas/pares';
import detalle from './casetas/populares.json';
import type { Sentido } from './casetas/populares';
import { rutaEntre, type Ruta, type TablaRutas } from './casetas/rutas';
import tabla from './casetas/rutas.json';
import type { Punto } from './mapa-ruta';

export interface Camino extends Ruta, Omit<Sentido, 'casetas' | 'pasa'> {
  casetas: { nombre: string; pesos: number; anio: number; lugar: Punto }[];
  pasa: Ciudad[];
}
export interface RutaPopular {
  slug: string;
  ruta: string;
  de: Ciudad;
  a: Ciudad;
  ida: Camino;
  regreso: Camino;
}

const ciudad = (slug: string) => CIUDADES.find((c) => c.slug === slug)!;

function camino(de: string, a: string): Camino {
  const s = (detalle as unknown as Record<string, Sentido>)[`${de}_${a}`]!;
  return {
    ...rutaEntre(tabla as TablaRutas, de, a)!,
    minutos: s.minutos,
    pasa: s.pasa.map(ciudad),
    casetas: s.casetas.map(([nombre, pesos, anio, x, y]) => ({
      ...{ nombre, pesos, anio },
      lugar: [x, y],
    })),
  };
}

export const RUTAS: RutaPopular[] = PARES.map(([de, a]) => ({
  slug: `${de}-a-${a}`,
  ruta: `/rutas/${de}-a-${a}/`,
  de: ciudad(de),
  a: ciudad(a),
  ida: camino(de, a),
  regreso: camino(a, de),
}));

/** La ruta de una dirección y si venía al revés: la de regreso va en la misma página. */
export function rutaDe(slug: string): { ruta: RutaPopular; alReves: boolean } | null {
  const directa = RUTAS.find((r) => r.slug === slug);
  if (directa) return { ruta: directa, alReves: false };
  const inversa = RUTAS.find((r) => `${r.a.slug}-a-${r.de.slug}` === slug);
  return inversa ? { ruta: inversa, alReves: true } : null;
}

/** Las que comparten una ciudad, primero las que salen de la misma. */
export const rutasCercanas = (r: RutaPopular, n: number): RutaPopular[] =>
  RUTAS.filter((o) => o !== r)
    .map((o) => ({
      o,
      peso: Number(o.de === r.a || o.a === r.a) * 2 + Number(o.de === r.de),
    }))
    .filter((x) => x.peso > 0)
    .sort((x, y) => y.peso - x.peso)
    .slice(0, n)
    .map((x) => x.o);

/** `243` → `4 h 3 min`. */
export function duracion(minutos: number): string {
  const [h, m] = [Math.floor(minutos / 60), minutos % 60];
  return [h > 0 ? `${h} h` : '', m > 0 ? `${m} min` : ''].filter(Boolean).join(' ');
}
