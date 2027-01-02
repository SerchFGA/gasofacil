// Los precios de la semana (T-022, RF-021): el promedio de hoy contra el de hace siete días. Todo sale
// de los promedios que guarda la ingesta; aquí no se escribe ninguna cifra.
import type { Producto } from './banderas';

/** Un promedio en los dos días que se comparan. `clave` es «MX» o la del estado. */
export interface FilaSemana {
  clave: string;
  producto: Producto;
  desde: string;
  hasta: string;
  antes: number;
  hoy: number;
}
export interface Semana {
  desde: string;
  hasta: string;
  /** Centavos de diferencia por combustible, en el orden de siempre. */
  pais: { producto: Producto; antes: number; hoy: number; cambio: number }[];
  /** Estados por cambio de la regular: primero donde más subió. */
  subieron: { clave: string; hoy: number; cambio: number }[];
  bajaron: { clave: string; hoy: number; cambio: number }[];
  /** Estados con la regular más barata en promedio. */
  baratos: { clave: string; hoy: number; cambio: number }[];
}

const PRODUCTOS = ['regular', 'premium', 'diesel'] as const;

/** Nulo si aún no hay dos días distintos que comparar. */
export function resumirSemana(filas: FilaSemana[], cuantos: number): Semana | null {
  const primera = filas.find((f) => f.clave === 'MX');
  if (!primera || primera.desde >= primera.hasta) return null;
  const pais = PRODUCTOS.flatMap((producto) => {
    const f = filas.find((x) => x.clave === 'MX' && x.producto === producto);
    return f ? [{ producto, antes: f.antes, hoy: f.hoy, cambio: f.hoy - f.antes }] : [];
  });
  const estados = filas
    .filter((f) => f.clave !== 'MX' && f.producto === 'regular')
    .map((f) => ({ clave: f.clave, hoy: f.hoy, cambio: f.hoy - f.antes }));
  const por = (orden: (a: (typeof estados)[0], b: (typeof estados)[0]) => number) =>
    estados.toSorted((a, b) => orden(a, b) || a.clave.localeCompare(b.clave));
  return {
    desde: primera.desde,
    hasta: primera.hasta,
    pais,
    subieron: por((a, b) => b.cambio - a.cambio)
      .filter((e) => e.cambio > 0)
      .slice(0, cuantos),
    bajaron: por((a, b) => a.cambio - b.cambio)
      .filter((e) => e.cambio < 0)
      .slice(0, cuantos),
    baratos: por((a, b) => a.hoy - b.hoy).slice(0, cuantos),
  };
}

/** «subió 3 centavos», «bajó 1 centavo», «no cambió»; desde un peso, en pesos. */
export function cambioEnPalabras(centavos: number): string {
  if (centavos === 0) return 'no cambió';
  const n = Math.abs(centavos);
  const cuanto = n >= 100 ? `$${(n / 100).toFixed(2)}` : `${n} centavo${n === 1 ? '' : 's'}`;
  return `${centavos > 0 ? 'subió' : 'bajó'} ${cuanto}`;
}
