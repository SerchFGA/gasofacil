import { PRODUCTOS, type PreciosEstacion, type Producto } from './tipos.ts';

export interface Cambio {
  placeId: number;
  producto: Producto;
  centavos: number;
  anterior: number | null;
}

/** Los precios de hoy que son nuevos o distintos al precio actual guardado. */
export function calcularCambios(
  hoy: Map<number, PreciosEstacion>,
  anteriores: Map<number, PreciosEstacion>,
): Cambio[] {
  const cambios: Cambio[] = [];
  for (const [placeId, precios] of hoy) {
    const antes = anteriores.get(placeId) ?? {};
    for (const producto of PRODUCTOS) {
      const centavos = precios[producto];
      if (centavos === undefined) continue;
      const anterior = antes[producto];
      if (anterior !== centavos)
        cambios.push({ placeId, producto, centavos, anterior: anterior ?? null });
    }
  }
  return cambios;
}
