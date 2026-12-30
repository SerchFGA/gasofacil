// RN-05 (redefinida por Sergio el 2026-12-17): una ficha se indexa solo si tiene precio vigente,
// municipio resuelto y dirección con calle del DENUE. Si no, va `noindex,follow` y fuera del
// sitemap. Con el nombre de respaldo («Gasolinera» más el permiso) toda estación tiene nombre, así
// que el nombre ya no filtra: la dirección es lo que evita miles de fichas casi iguales.

export interface DatosIndexacion {
  precioVigente: boolean;
  cveMun: string | null;
  calle: string | null;
}

/** Un estado se indexa si algún combustible tiene promedio. Recibe cuántas estaciones entran a cada uno. */
export const hayPromedio = (n: Record<string, number>): boolean =>
  Object.values(n).some((x) => x > 0);

export function esIndexable(d: DatosIndexacion): boolean {
  return d.precioVigente && d.cveMun !== null && d.calle !== null && d.calle.trim() !== '';
}
