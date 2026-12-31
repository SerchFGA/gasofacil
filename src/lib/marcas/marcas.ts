// Las marcas con página propia (RF-013) y qué estaciones tiene cada una. La lista la arma
// scripts/marcas/generar.ts por cercanía: son las que se pudieron identificar, no todas.
import parametros from '../../../config/parametros.json';
import datos from './estaciones.json';

/** El id es el mismo de la guía de facturación, si la hay. */
const NOMBRES: Record<string, string> = {
  arco: 'Arco',
  bp: 'BP',
  g500: 'G500',
  gulf: 'Gulf',
  mobil: 'Mobil',
  orsan: 'Orsan',
  'oxxo-gas': 'Oxxo Gas',
  'petro-seven': 'Petro Seven',
  rendichicas: 'Rendichicas',
  repsol: 'Repsol',
  shell: 'Shell',
  valero: 'Valero',
};

export interface Marca {
  id: string;
  nombre: string;
  ruta: string;
  /** Segmentos de permiso, como en la URL de la ficha. */
  permisos: string[];
}

/** De la que tiene más estaciones a la que tiene menos. */
export const MARCAS: Marca[] = Object.entries(datos.marcas as Record<string, string[]>)
  .filter(([id, l]) => NOMBRES[id] && l.length >= parametros.MARCA_MIN_ESTACIONES)
  .map(([id, permisos]) => ({ id, nombre: NOMBRES[id]!, ruta: `/marcas/${id}/`, permisos }))
  .sort((a, b) => b.permisos.length - a.permisos.length);

const porPermiso = new Map(MARCAS.flatMap((m) => m.permisos.map((p) => [p, m] as const)));

/** La marca con página de una estación, por el segmento de su permiso. */
export const marcaDe = (segmento: string): Marca | null => porPermiso.get(segmento) ?? null;

export const EDICION_DENUE = datos.edicion_denue;
