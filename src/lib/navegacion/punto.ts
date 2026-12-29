// A dónde mandan «Ir con Google Maps» y «Ir con Waze» (RF-004). Solo para llegar: las distancias, el
// municipio y los datos estructurados siguen con el punto oficial de la CNE.
import datos from './puntos.json';

const puntos = new Map(Object.entries(datos.puntos));

/**
 * La llave es el punto de la CNE que se evaluó: si ella lo corrige, el nuestro deja de aplicar solo.
 * `osm` dice si hay que dar el crédito.
 */
export function puntoParaLlegar(lat: number, lon: number): { destino: string; osm: boolean } {
  const cne = `${lat},${lon}`;
  const otro = puntos.get(cne);
  return { destino: otro ?? cne, osm: otro !== undefined };
}
