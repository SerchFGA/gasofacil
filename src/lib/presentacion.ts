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

/** «a 340 m» o «a 1.3 km», sin «0 m» ni «1000 m». */
export function distancia(metros: number): string {
  const m = Math.round(metros / 10) * 10;
  if (m === 0) return 'a menos de 10 m';
  return m < 1000 ? `a ${m} m` : `a ${(metros / 1000).toFixed(1)} km`;
}
