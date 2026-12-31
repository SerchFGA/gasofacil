// Página del precio en 2027 (T-017, RF-016): el impuesto por periodo, que cambia con cada acuerdo de
// Hacienda, y cuánto se ha movido el promedio desde el cierre de 2026.
import impuesto from '../content/precio-2027/impuesto.json';
import type { Producto } from './banderas';

export type PeriodoImpuesto = (typeof impuesto.periodos)[number];

const ultimo = (hasta: string) => impuesto.periodos.findLast((p) => p.hasta <= hasta)!;

/** El último de 2026: contra él se compara todo el año. */
export const ultimoDe2026 = (): PeriodoImpuesto => ultimo('2026-12-31');

/** El más reciente que se leyó en el Diario Oficial; puede no haber empezado o ya haber terminado. */
export const periodoReciente = (): PeriodoImpuesto => impuesto.periodos.at(-1)!;

/** De diezmilésimas de peso, como publica el Diario, a centavos. */
export const centavosDe = (diezmilesimas: number) => Math.round(diezmilesimas / 100);

export function estadoPeriodo(
  p: { desde: string; hasta: string },
  hoy: string,
): 'antes' | 'vigente' | 'terminado' {
  if (hoy < p.desde) return 'antes';
  return hoy <= p.hasta ? 'vigente' : 'terminado';
}

/** Ya pasó el plazo que anunciaron para el tope: la página deja de afirmar que sigue. */
export const topeVencido = (hoy: string) => hoy > impuesto.tope.ultimo_dia;

/** `2026-12-31` en el centro de México. */
export const hoyEnMexico = (ahora: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(ahora);

export interface CambioDelAno {
  producto: Producto;
  cierre: number;
  hoy: number;
  /** Centavos: hoy menos el cierre de 2026. */
  cambio: number;
}

/** Vacío mientras el dato de la CNE siga siendo de 2026. */
export function cambioDelAno(
  cierre: Partial<Record<Producto, number>>,
  hoy: Partial<Record<Producto, number>>,
  fecha: string | null,
): CambioDelAno[] {
  if (!fecha || fecha < '2027-01-01') return [];
  return (['regular', 'premium', 'diesel'] as const).flatMap((producto) => {
    const [a, b] = [cierre[producto], hoy[producto]];
    return a === undefined || b === undefined
      ? []
      : [{ producto, cierre: a, hoy: b, cambio: b - a }];
  });
}
