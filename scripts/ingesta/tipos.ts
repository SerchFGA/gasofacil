export const PRODUCTOS = ['regular', 'premium', 'diesel'] as const;
export type Producto = (typeof PRODUCTOS)[number];

/** Precios de una estación en centavos, por producto. */
export type PreciosEstacion = Partial<Record<Producto, number>>;

export interface BloquePrecio {
  placeId: number;
  producto: Producto;
  texto: string;
}

export interface Ubicacion {
  placeId: number;
  razonSocial: string;
  permiso: string;
  lon: number | null;
  lat: number | null;
}

export interface EnCuarentena {
  placeId: number;
  producto: Producto;
  motivo: 'CONFLICTO_DUPLICADO' | 'PRECIO_INVALIDO';
  valores: string[];
}

export interface Umbrales {
  precioMinCentavos: number;
  precioMaxCentavos: number;
  topeRegularCentavos: number;
  topeDieselCentavos: number;
  saltoBruscoPct: number;
  variacionConteoPct: number;
  cuarentenaPct: number;
}
