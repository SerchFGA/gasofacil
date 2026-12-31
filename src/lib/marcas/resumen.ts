// Los promedios de una marca y sus estaciones más baratas (RF-013). Un precio FUERA_DE_RANGO no
// cuenta, igual que en los demás promedios del sitio (RN-02).
import { fueraDeRango } from '../banderas';
import type { EstacionMarca, Producto } from '../datos/consultas';

export interface Promedio {
  centavos: number;
  n: number;
}
export interface EstadoMarca {
  cve: string;
  nombre: string;
  slug: string;
  estaciones: number;
  /** De la regular; null con menos estaciones que el mínimo. */
  promedio: number | null;
}

const PRODUCTOS: Producto[] = ['regular', 'premium', 'diesel'];

const promediar = (precios: number[]): Promedio | null =>
  precios.length
    ? {
        centavos: Math.round(precios.reduce((a, b) => a + b, 0) / precios.length),
        n: precios.length,
      }
    : null;

const validos = (filas: EstacionMarca[], p: Producto) =>
  filas.flatMap((f) => (f[p] !== null && !fueraDeRango(f[`${p}_banderas`]) ? [f[p]] : []));

export function resumenMarca(
  filas: EstacionMarca[],
  o: { minEstado: number; baratas: number },
): {
  promedios: Partial<Record<Producto, Promedio>>;
  estados: EstadoMarca[];
  baratas: EstacionMarca[];
} {
  const promedios: Partial<Record<Producto, Promedio>> = {};
  for (const p of PRODUCTOS) {
    const r = promediar(validos(filas, p));
    // Con una sola estación el promedio es ella misma.
    if (r && r.n > 1) promedios[p] = r;
  }
  const estados = [...Map.groupBy(filas, (f) => f.cve_ent).values()]
    .map((l) => {
      const r = promediar(validos(l, 'regular'));
      return {
        cve: l[0]!.cve_ent,
        nombre: l[0]!.estado,
        slug: l[0]!.estado_slug,
        estaciones: l.length,
        promedio: r && r.n >= o.minEstado ? r.centavos : null,
      };
    })
    .sort((a, b) => b.estaciones - a.estaciones || a.nombre.localeCompare(b.nombre, 'es-MX'));
  const baratas = filas
    .filter((f) => f.regular !== null && !fueraDeRango(f.regular_banderas))
    .sort((a, b) => a.regular! - b.regular! || a.permiso.localeCompare(b.permiso))
    .slice(0, o.baratas);
  return { promedios, estados, baratas };
}
