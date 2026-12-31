// Cuánta gasolina gasta un viaje y cuánto cuesta (RF-019). Todo corre en el teléfono.
// Se importa cada parámetro por su nombre para no mandar el archivo entero al teléfono.
import {
  VIAJE_CASETAS_MAX,
  VIAJE_KM_EJEMPLO,
  VIAJE_KM_MAX,
  VIAJE_RENDIMIENTO_EJEMPLO,
  VIAJE_RENDIMIENTO_MAX,
} from '../../config/parametros.json';

/** Con lo que abre la página: un ejemplo, no un promedio de los autos ni un valor recomendado. */
export const EJEMPLO = { km: VIAJE_KM_EJEMPLO, rendimiento: VIAJE_RENDIMIENTO_EJEMPLO };
export const LIMITES = {
  km: { min: 1, max: VIAJE_KM_MAX },
  rendimiento: { min: 1, max: VIAJE_RENDIMIENTO_MAX },
  casetas: { min: 0, max: VIAJE_CASETAS_MAX },
};

export interface Viaje {
  /** Solo de ida. */
  km: number;
  idaYVuelta: boolean;
  /** Kilómetros por litro. */
  rendimiento: number;
  /** Centavos por litro. */
  precio: number;
  /** Centavos de todo el viaje, tal como los escribió la persona. */
  casetas: number;
}

export function costoViaje(v: Viaje): { litros: number; gasolina: number; total: number } {
  const litros = (v.km * (v.idaYVuelta ? 2 : 1)) / v.rendimiento;
  const gasolina = Math.round(litros * v.precio);
  return { litros, gasolina, total: gasolina + v.casetas };
}

/** `1,250.5` o `12` a número; `null` si está vacío, no es número o se sale de los límites. */
export function numeroEn(texto: string, l: { min: number; max: number }): number | null {
  const junto = texto.replace(/[\s$]/g, '');
  // La coma solo separa miles: «12,5» puede ser 12.5, y leerlo como 125 daría una cuenta falsa.
  const limpio = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(junto) ? junto.replaceAll(',', '') : junto;
  if (!/^\d+(\.\d+)?$/.test(limpio)) return null;
  const n = Number(limpio);
  return n >= l.min && n <= l.max ? n : null;
}
