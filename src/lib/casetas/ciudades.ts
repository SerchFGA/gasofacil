// Ciudades entre las que se calcula una ruta (T-019). Coordenadas de su localidad en el catálogo único
// del INEGI (wscatgeo, 2027-01-01). El slug es la llave de la ciudad en
// rutas.json: si cambia, se corre otra vez el generador.
import lista from './ciudades.json';

export interface Ciudad {
  slug: string;
  nombre: string;
  ent: string;
  lat: number;
  lon: number;
}

export const CIUDADES: Ciudad[] = (lista as [string, string, string, number, number][]).map(
  ([slug, nombre, ent, lat, lon]) => ({ slug, nombre, ent, lat, lon }),
);

/** Baja California Sur solo se une por tierra con Baja California: al resto se cruza en transbordador. */
export function porTierra(entA: string, entB: string): boolean {
  const aislada = (x: string, y: string) => x === '03' && y !== '02' && y !== '03';
  return !aislada(entA, entB) && !aislada(entB, entA);
}
