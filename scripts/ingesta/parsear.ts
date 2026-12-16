import { XMLParser } from 'fast-xml-parser';
import { PRODUCTOS, type BloquePrecio, type Producto, type Ubicacion } from './tipos.ts';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (nombre) => nombre === 'place' || nombre === 'gas_price',
});

const sinBom = (xml: string) => xml.replace(/^\uFEFF/, '');

interface NodoPrecio {
  type?: string;
  '#text'?: string;
}
interface NodoLugar {
  place_id?: string;
  gas_price?: NodoPrecio[];
  name?: string;
  cre_id?: string;
  location?: { x?: string; y?: string };
}

function lugares(xml: string): NodoLugar[] {
  const doc = parser.parse(sinBom(xml)) as { places?: { place?: NodoLugar[] } };
  return doc.places?.place ?? [];
}

const esProducto = (t: string | undefined): t is Producto =>
  (PRODUCTOS as readonly string[]).includes(t ?? '');

/** Un bloque por cada <gas_price>, en el orden del archivo (con place_id repetidos). */
export function parsearPrecios(xml: string): BloquePrecio[] {
  const bloques: BloquePrecio[] = [];
  for (const lugar of lugares(xml)) {
    const placeId = Number(lugar.place_id);
    if (!Number.isInteger(placeId)) continue;
    for (const precio of lugar.gas_price ?? []) {
      if (esProducto(precio.type)) {
        bloques.push({ placeId, producto: precio.type, texto: String(precio['#text'] ?? '') });
      }
    }
  }
  return bloques;
}

const coordenada = (v: unknown): number | null => {
  if (typeof v !== 'string' || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function parsearUbicaciones(xml: string): Ubicacion[] {
  return lugares(xml)
    .map((l) => ({
      placeId: Number(l.place_id),
      razonSocial: String(l.name ?? '').trim(),
      permiso: String(l.cre_id ?? '').trim(),
      lon: coordenada(l.location?.x),
      lat: coordenada(l.location?.y),
    }))
    .filter((u) => Number.isInteger(u.placeId));
}
