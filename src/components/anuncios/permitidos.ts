// Dónde puede ir un anuncio (T-012, RF-012, RN-06, RN-07). Zona delicada: el script de Google corre en
// el mismo dominio y puede leer lo que el sitio guarda en el teléfono. Antes de encenderlos, ver
// ANUNCIOS_ACTIVOS en config/parametros.json. Decide la ruta, no la página que pone el espacio.
import parametros from '../../../config/parametros.json';

export type TipoAnuncio = keyof typeof parametros.ANUNCIOS_ESPACIOS;

/** Solo estas cuatro. Una ruta nueva no lleva anuncios hasta agregarse aquí. */
const RUTAS: [RegExp, TipoAnuncio][] = [
  [/^\/gasolineras\/[^/]+\/$/, 'estado'],
  [/^\/gasolineras\/[^/]+\/[^/]+\/$/, 'municipio'],
  [/^\/gasolineras\/[^/]+\/[^/]+\/[^/]+\/$/, 'ficha'],
  [/^\/marcas\/[^/]+\/$/, 'marca'],
];

/** El id del bloque de AdSense para una ruta, o null si ahí no va ninguno. */
export function espacioDe(
  ruta: string,
  indexada: boolean,
  config: {
    ANUNCIOS_ACTIVOS: boolean;
    ANUNCIOS_ESPACIOS: Record<TipoAnuncio, string>;
  } = parametros,
): string | null {
  if (!config.ANUNCIOS_ACTIVOS || !indexada) return null;
  const tipo = RUTAS.find(([r]) => r.test(ruta))?.[1];
  return (tipo && config.ANUNCIOS_ESPACIOS[tipo]) || null;
}
