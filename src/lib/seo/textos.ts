// Títulos y descripciones de las páginas de datos (skill seo-programatico). La descripción lleva
// una cifra real y la fecha del dato; el título no pasa de MAX_TITULO.
import { fechaLarga, pesos } from '../presentacion';

const MARCA = ' | gasofacil';
const MAX_TITULO = 70;

function recortar(texto: string, max: number): string {
  return texto.length <= max ? texto : `${texto.slice(0, max - 1).trimEnd()}…`;
}

/** Plantilla larga si cabe; si no, la corta («precio hoy»); si tampoco, el nombre recortado. */
export function tituloFicha(nombre: string, municipio: string): string {
  const largo = `${nombre} en ${municipio}: precio de gasolina hoy${MARCA}`;
  if (largo.length <= MAX_TITULO) return largo;
  const corto = `${nombre}, ${municipio}: precio hoy${MARCA}`;
  if (corto.length <= MAX_TITULO) return corto;
  return `${recortar(nombre, MAX_TITULO - MARCA.length)}${MARCA}`;
}

export function tituloMunicipio(municipio: string, estado: string): string {
  return `Gasolineras en ${municipio}, ${estado}: precios de hoy${MARCA}`;
}

export function tituloEstado(estado: string): string {
  return `Gasolineras en ${estado}: precios de hoy${MARCA}`;
}

export function descripcionFicha(d: {
  nombre: string;
  municipio: string;
  regular: number | null;
  fecha: string;
}): string {
  const precio = d.regular === null ? '' : ` Regular a ${pesos(d.regular)}.`;
  return `Precio de gasolina y diésel en ${d.nombre}, ${d.municipio}.${precio} Dato de la CNE del ${fechaLarga(d.fecha)}, comparado con las cercanas.`;
}

export function descripcionMunicipio(d: {
  municipio: string;
  estado: string;
  n: number;
  minimo: number | null;
  fecha: string;
}): string {
  const min = d.minimo === null ? '' : ` La regular más barata, a ${pesos(d.minimo)}.`;
  return `${d.n} gasolineras en ${d.municipio}, ${d.estado}, ordenadas por precio.${min} Dato de la CNE del ${fechaLarga(d.fecha)}.`;
}

export function descripcionEstado(d: {
  estado: string;
  n: number;
  minimo: number | null;
  fecha: string;
}): string {
  const min = d.minimo === null ? '' : ` La regular más barata, a ${pesos(d.minimo)}.`;
  return `Precios de gasolina en ${d.n} gasolineras de ${d.estado}, por municipio.${min} Dato de la CNE del ${fechaLarga(d.fecha)}.`;
}
