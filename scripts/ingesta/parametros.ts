import { aCentavos } from './centavos.ts';
import type { Umbrales } from './tipos.ts';

export type Parametros = Record<string, unknown>;

/** Lee `config/parametros.json`: las cifras técnicas viven ahí y solo ahí. */
export function leerParametros(json: string): Parametros {
  const datos: unknown = JSON.parse(json);
  if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) {
    throw new Error('config/parametros.json debe ser un objeto');
  }
  return datos as Parametros;
}

export function numero(params: Parametros, nombre: string): number {
  const v = params[nombre];
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`Falta el parámetro numérico ${nombre} en config/parametros.json`);
  }
  return v;
}

function centavos(params: Parametros, nombre: string): number {
  // String(v) conserva los decimales que trae el JSON: 40.005 no es un precio y se rechaza.
  const c = aCentavos(String(numero(params, nombre)));
  if (c === null) throw new Error(`El parámetro ${nombre} no es un precio válido`);
  return c;
}

export function umbralesDe(params: Parametros): Umbrales {
  return {
    precioMinCentavos: centavos(params, 'PRECIO_MIN_VALIDO'),
    precioMaxCentavos: centavos(params, 'PRECIO_MAX_VALIDO'),
    topeRegularCentavos: centavos(params, 'TOPE_REGULAR'),
    topeDieselCentavos: centavos(params, 'TOPE_DIESEL'),
    saltoBruscoPct: numero(params, 'SALTO_BRUSCO'),
    variacionConteoPct: numero(params, 'UMBRAL_VARIACION_CONTEO'),
    cuarentenaPct: numero(params, 'UMBRAL_CUARENTENA'),
    limiteEscriturasDia: numero(params, 'LIMITE_ESCRITURAS_DIA'),
    mexico: {
      lonMin: numero(params, 'MEXICO_LON_MIN'),
      lonMax: numero(params, 'MEXICO_LON_MAX'),
      latMin: numero(params, 'MEXICO_LAT_MIN'),
      latMax: numero(params, 'MEXICO_LAT_MAX'),
    },
  };
}

/** Hora (0–23, America/Mexico_City) a la que la CNE publica el archivo del día. */
export function horaPublicacion(params: Parametros): number {
  const h = numero(params, 'HORA_PUBLICACION_CNE');
  if (!Number.isInteger(h) || h < 0 || h > 23) {
    throw new Error('HORA_PUBLICACION_CNE debe ser una hora entera entre 0 y 23');
  }
  return h;
}
