import { aCentavos } from './centavos.ts';
import type { BloquePrecio, EnCuarentena, PreciosEstacion, Producto } from './tipos.ts';

/**
 * Junta los bloques de precios por place_id. Valores iguales repetidos cuentan una vez; si el
 * mismo producto trae valores distintos, ese producto va a cuarentena y no se publica.
 */
export function fusionarPrecios(bloques: BloquePrecio[]): {
  precios: Map<number, PreciosEstacion>;
  cuarentena: EnCuarentena[];
} {
  const vistos = new Map<number, Map<Producto, string[]>>();
  for (const b of bloques) {
    const porProducto = vistos.get(b.placeId) ?? new Map<Producto, string[]>();
    const textos = porProducto.get(b.producto) ?? [];
    textos.push(b.texto.trim());
    porProducto.set(b.producto, textos);
    vistos.set(b.placeId, porProducto);
  }

  const precios = new Map<number, PreciosEstacion>();
  const cuarentena: EnCuarentena[] = [];
  for (const [placeId, porProducto] of vistos) {
    const estacion: PreciosEstacion = {};
    for (const [producto, textos] of porProducto) {
      const distintos = [...new Set(textos)];
      const centavos = distintos.map(aCentavos);
      const valoresUnicos = new Set(centavos);
      if (centavos.some((c) => c === null)) {
        cuarentena.push({ placeId, producto, motivo: 'PRECIO_INVALIDO', valores: distintos });
      } else if (valoresUnicos.size > 1) {
        cuarentena.push({ placeId, producto, motivo: 'CONFLICTO_DUPLICADO', valores: distintos });
      } else {
        estacion[producto] = centavos[0]!;
      }
    }
    if (Object.keys(estacion).length > 0) precios.set(placeId, estacion);
  }
  return { precios, cuarentena };
}
