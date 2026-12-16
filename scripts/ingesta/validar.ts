import type { PreciosEstacion, Producto, Ubicacion, Umbrales } from './tipos.ts';

export type BanderaEstacion =
  'PREMIUM_MENOR_REGULAR' | 'SIN_COORDENADAS' | 'FUERA_DE_MEXICO' | 'SIN_UBICACION';
export type BanderaProducto = 'FUERA_DE_RANGO' | 'SALTO_BRUSCO' | 'SOBRE_TOPE';

export interface Banderas {
  estacion: BanderaEstacion[];
  producto: Partial<Record<Producto, BanderaProducto[]>>;
}

// Caja aproximada de México (lon, lat). Sirve para detectar coordenadas absurdas, no fronteras.
const MEXICO = { lonMin: -118.5, lonMax: -86.5, latMin: 14.3, latMax: 32.8 };

/** Banderas de una estación: se muestran con el dato, nunca lo borran (RN-02). */
export function banderasDeEstacion(
  entrada: {
    precios: PreciosEstacion;
    ubicacion: Ubicacion | undefined;
    anteriores: PreciosEstacion;
  },
  u: Umbrales,
): Banderas {
  const { precios, ubicacion, anteriores } = entrada;
  const estacion: BanderaEstacion[] = [];
  const producto: Banderas['producto'] = {};
  const agregar = (p: Producto, b: BanderaProducto) => (producto[p] ??= []).push(b);

  if (
    precios.regular !== undefined &&
    precios.premium !== undefined &&
    precios.premium < precios.regular
  ) {
    estacion.push('PREMIUM_MENOR_REGULAR');
  }
  if (!ubicacion) {
    estacion.push('SIN_UBICACION');
  } else if (ubicacion.lon === null || ubicacion.lat === null) {
    estacion.push('SIN_COORDENADAS');
  } else if (
    ubicacion.lon < MEXICO.lonMin ||
    ubicacion.lon > MEXICO.lonMax ||
    ubicacion.lat < MEXICO.latMin ||
    ubicacion.lat > MEXICO.latMax
  ) {
    estacion.push('FUERA_DE_MEXICO');
  }

  for (const [p, centavos] of Object.entries(precios) as [Producto, number][]) {
    if (centavos < u.precioMinCentavos || centavos > u.precioMaxCentavos)
      agregar(p, 'FUERA_DE_RANGO');
    const anterior = anteriores[p];
    if (
      anterior !== undefined &&
      Math.abs(centavos - anterior) * 100 > u.saltoBruscoPct * anterior
    ) {
      agregar(p, 'SALTO_BRUSCO');
    }
    if (p === 'regular' && centavos > u.topeRegularCentavos) agregar(p, 'SOBRE_TOPE');
    if (p === 'diesel' && centavos > u.topeDieselCentavos) agregar(p, 'SOBRE_TOPE');
  }
  return { estacion, producto };
}
