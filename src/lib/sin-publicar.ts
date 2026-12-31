// Los combustibles que la ingesta no publicó (cuarentena) y por qué: la ficha lo dice en lugar de
// dejar un hueco (RN-02). Los precios en conflicto se muestran juntos; no se escoge uno.
import type { Cuarentena, Producto } from './datos/consultas';
import { pesos } from './presentacion';

export interface SinPublicar {
  producto: Producto;
  texto: string;
}

const INVALIDO = 'El precio que trae la CNE no es válido. Confírmalo en la estación.';

function texto(q: Cuarentena): string {
  if (q.motivo !== 'CONFLICTO_DUPLICADO') return INVALIDO;
  const centavos = q.valores.split('|').map((v) => Math.round(Number(v) * 100));
  if (centavos.some((c) => !(c > 0))) return INVALIDO;
  const unicos = [...new Set(centavos)].sort((a, b) => a - b);
  const cuantos = unicos.length === 2 ? 'dos' : String(unicos.length);
  const lista = new Intl.ListFormat('es-MX').format(unicos.map(pesos));
  return `La CNE trae ${cuantos} precios distintos, ${lista}. Confírmalo en la estación.`;
}

/** Solo lo del dato vigente (`fecha`) y de combustibles sin precio publicado. */
export function sinPublicar(
  cuarentena: Cuarentena[],
  precios: { producto: Producto }[],
  fecha: string | null,
): SinPublicar[] {
  return cuarentena
    .filter((q) => q.fecha === fecha && !precios.some((p) => p.producto === q.producto))
    .map((q) => ({ producto: q.producto, texto: texto(q) }));
}

const ORDEN: Producto[] = ['regular', 'premium', 'diesel'];

/** Los renglones del letrero siempre en el mismo orden, con precio o sin él. */
export function enOrden<F extends { producto: Producto }>(
  filas: F[],
  sin: SinPublicar[],
): (F | SinPublicar)[] {
  return [...filas, ...sin].sort((a, b) => ORDEN.indexOf(a.producto) - ORDEN.indexOf(b.producto));
}
