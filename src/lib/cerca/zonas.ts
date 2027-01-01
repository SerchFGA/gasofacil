// «Cerca de mí» en el teléfono (T-013 bloque 3, RF-006, RN-06, ADR-16). Funciones puras: reciben el
// punto, no lo guardan ni lo escriben en ningún lado. El servidor solo ve qué zonas se piden, y
// siempre son las mismas cuatro para todo un cuadro de un grado por lado (unos 100 km).
// Cada parámetro por su nombre: así el teléfono no baja el archivo entero.
import {
  CERCA_MAX_LISTA,
  CERCA_RADIO_KM,
  MEXICO_LAT_MAX,
  MEXICO_LAT_MIN,
  MEXICO_LON_MAX,
  MEXICO_LON_MIN,
} from '../../../config/parametros.json';

const RADIO_TIERRA_M = 6371000;

/** Distancia en metros entre dos puntos (haversine). */
export function distanciaM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * RADIO_TIERRA_M * Math.asin(Math.sqrt(a)));
}

export type Combustible = 'regular' | 'premium' | 'diesel';

/** Centavos, 1 si está fuera de rango, y sus avisos cortos. */
export type PrecioZona = [centavos: number, dudoso: 0 | 1, avisos: string[]];

/** Una estación en la respuesta de una zona: arreglos, para que pese poco. */
export type EstacionZona = [
  lat: number,
  lon: number,
  nombre: string,
  detalle: string | null,
  ruta: string | null,
  regular: PrecioZona | null,
  premium: PrecioZona | null,
  diesel: PrecioZona | null,
];

export interface RespuestaZona {
  fecha: string | null;
  /** Edición del DENUE si alguna trae calle o colonia (RN-09). */
  edicion: string | null;
  estaciones: EstacionZona[];
}

/** El cuadro de un grado (de medio grado a medio grado) en el que cae: es lo que ve el servidor. */
const cuadro = (x: number) => Math.floor(x - 0.5);

/**
 * Los cuadros que tocan México, enteros. Si se cortaran en la caja, las zonas de Tijuana solo se
 * pedirían desde 32.5 a 32.8 grados y dirían que la persona está en esa franja; así también las
 * pide quien está al otro lado de la frontera, que además tiene cerca las gasolineras de este.
 */
const toca = (x: number, min: number, max: number) => {
  const c = cuadro(x);
  return c >= cuadro(min) && c <= cuadro(max);
};

/** Una de las zonas que pide algún cuadro: la suya o la que sigue. */
const esPedible = (lat: number, lon: number) =>
  lat >= cuadro(MEXICO_LAT_MIN) &&
  lat <= cuadro(MEXICO_LAT_MAX) + 1 &&
  lon >= cuadro(MEXICO_LON_MIN) &&
  lon <= cuadro(MEXICO_LON_MAX) + 1;

const ENTERO = '(0|-?[1-9]\\d{0,2})';
const NOMBRE = new RegExp(`^${ENTERO}_${ENTERO}$`);

/** La esquina suroeste de una zona, o null si está mal escrita o lejos de México. */
export function leerNombreZona(texto: string): { lat: number; lon: number } | null {
  const m = texto.match(NOMBRE);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return esPedible(lat, lon) ? { lat, lon } : null;
}

/**
 * Las zonas que cubren `CERCA_RADIO_KM` alrededor del punto: la propia y las tres del lado al que
 * se acerca. Siempre cuatro y de menor a mayor, para no decir cuál es la propia. Null lejos de México.
 */
export function zonasDe(lat: number, lon: number): string[] | null {
  if (!toca(lat, MEXICO_LAT_MIN, MEXICO_LAT_MAX) || !toca(lon, MEXICO_LON_MIN, MEXICO_LON_MAX))
    return null;
  const par = (x: number) => [cuadro(x), cuadro(x) + 1];
  return par(lat).flatMap((a) => par(lon).map((o) => `${a}_${o}`));
}

export interface Cercana {
  estacion: EstacionZona;
  precio: PrecioZona;
  metros: number;
}

const COLUMNA = { regular: 5, premium: 6, diesel: 7 } as const;

/**
 * Las `CERCA_MAX_LISTA` más cercanas que venden el combustible dentro de `CERCA_RADIO_KM`, de la
 * más barata a la más cara; las que están fuera de rango, al final (RN-02).
 */
export function masCercanas(
  estaciones: EstacionZona[],
  punto: { lat: number; lon: number },
  combustible: Combustible,
): Cercana[] {
  return estaciones
    .flatMap((estacion) => {
      const precio = estacion[COLUMNA[combustible]];
      if (!precio) return [];
      const metros = distanciaM(punto.lat, punto.lon, estacion[0], estacion[1]);
      return metros <= CERCA_RADIO_KM * 1000 ? [{ estacion, precio, metros }] : [];
    })
    .sort((a, b) => a.metros - b.metros)
    .slice(0, CERCA_MAX_LISTA)
    .sort((a, b) => a.precio[1] - b.precio[1] || a.precio[0] - b.precio[0] || a.metros - b.metros);
}
