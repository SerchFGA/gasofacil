// Formato y semáforo de las páginas de datos (T-013, RF-004, RF-005). Los precios llegan en
// centavos enteros y solo aquí se vuelven texto; nada de esto calcula con decimales.

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** `2345` → `$23.45`. */
export function pesos(centavos: number): string {
  const enteros = Math.trunc(centavos / 100);
  const resto = String(Math.abs(centavos % 100)).padStart(2, '0');
  return `$${enteros.toLocaleString('en-US')}.${resto}`;
}

/** `2026-12-24` → `24 de diciembre de 2026`. Se arma del texto para no depender de la zona. */
export function fechaLarga(fecha: string): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  return `${d} de ${MESES[m! - 1]} de ${a}`;
}

/** `2026-12-24` → `24 dic`, para los extremos de una gráfica. */
export function fechaCorta(fecha: string): string {
  const [, m, d] = fecha.slice(0, 10).split('-').map(Number);
  return `${d} ${MESES[m! - 1]!.slice(0, 3)}`;
}

export interface Rotulo {
  titulo: string;
  /** La estación no tiene calle en el DENUE: su nombre es el permiso. */
  sinCalle: boolean;
}

/**
 * Cómo se escribe en pantalla el nombre de `nombreMostrado`, que no cambia (de él salen el slug,
 * los títulos y el JSON-LD): el permiso va sin su terminación (`/EXP/ES/2016`), que no le dice nada
 * a quien maneja; completo está en los datos de la ficha. En una lista, `corto` quita además
 * «Gasolinera», que se repetiría en cada fila.
 */
export function rotulo(nombre: string, corto = false): Rotulo {
  const permiso = nombre.match(/^(Gasolinera (?:\w+\/)*\d+)\/EXP\/ES\/\d{4}$/i);
  if (permiso) return { titulo: permiso[1]!, sinCalle: true };
  return { titulo: corto ? nombre.replace(/^Gasolinera /, '') : nombre, sinCalle: false };
}

/** Texto para comparar en un filtro: sin acentos ni mayúsculas. */
export function plano(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Lo que se ahorra en `litros` al cargar en `propio` en vez de `otro`, en centavos; nunca negativo. */
export function ahorro(otro: number, propio: number, litros: number): number {
  return Math.max(0, (otro - propio) * litros);
}

export type Semaforo = 'barato' | 'normal' | 'caro';

/** Barato o caro si se aleja al menos `pct` por ciento del promedio; sin promedio, nada. */
export function semaforo(centavos: number, promedio: number | null, pct: number): Semaforo | null {
  if (promedio === null || promedio <= 0) return null;
  const dif = ((centavos - promedio) / promedio) * 100;
  if (dif <= -pct) return 'barato';
  if (dif >= pct) return 'caro';
  return 'normal';
}

/** `denue-2026-05-v4` → `mayo de 2026` (RN-09: la edición del DENUE se dice). */
export function edicionDenue(edicion: string | null): string | null {
  const m = edicion?.match(/(\d{4})-(\d{2})/);
  return m ? `${MESES[Number(m[2]) - 1]} de ${m[1]}` : null;
}

/** «1 estación» o «12 estaciones». */
export function estaciones(n: number): string {
  return `${n} ${n === 1 ? 'estación' : 'estaciones'}`;
}

export const COMBUSTIBLES = { regular: 'regular', premium: 'premium', diesel: 'diésel' } as const;

/**
 * «de 12,345 gasolineras con regular»: de cuántas sale un promedio. Son las que tienen un precio
 * que cuenta de ese combustible, no todas las del lugar.
 */
export function deCuantas(n: number, producto: keyof typeof COMBUSTIBLES): string {
  return `de ${n.toLocaleString('en-US')} ${n === 1 ? 'gasolinera' : 'gasolineras'} con ${COMBUSTIBLES[producto]}`;
}

/** «a 340 m» o «a 1.3 km», sin «0 m» ni «1000 m». */
export function distancia(metros: number): string {
  const m = Math.round(metros / 10) * 10;
  if (m === 0) return 'a menos de 10 m';
  return m < 1000 ? `a ${m} m` : `a ${(metros / 1000).toFixed(1)} km`;
}

/** Filas que una lista larga de estaciones deja a la vista antes de «Ver las N». */
export const FILAS_A_LA_VISTA = 20;
