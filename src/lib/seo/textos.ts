// Títulos y descripciones de las páginas de datos (skill seo-programatico). La descripción lleva
// una cifra real y la fecha del dato; el título no pasa de MAX_TITULO.
import { fechaLarga, pesos } from '../presentacion';

/** Fecha del aviso de privacidad: la dice la página y va como `lastmod` en el sitemap. */
export const AVISO_ACTUALIZADO = '2026-12-31';

const MARCA = ' | gasofacil';
const MAX_TITULO = 70;
/** Con menos letras, un nombre recortado ya no dice qué calle es. */
const MIN_NOMBRE = 30;
/** Un número más largo («Lote 4 Manzana 12 Esquina…») se recorta con la calle. */
const MAX_NUMERO = 8;

function recortar(texto: string, max: number): string {
  return texto.length <= max ? texto : `${texto.slice(0, max - 1).trimEnd()}…`;
}

/**
 * La primera plantilla que cabe. El municipio distingue calles que se repiten en todo el país: antes
 * que perderlo se quita la marca, que el buscador muestra aparte. Si ninguna cabe, se recorta el nombre.
 */
export function tituloFicha(
  nombre: string,
  municipio: string,
  extra: { numero: string | null; colonia: string | null } = { numero: null, colonia: null },
): string {
  const numero = extra.numero?.trim() ?? '';
  // Sin número, dos gasolineras de la misma calle solo se distinguen por su colonia.
  const colonia = numero === '' ? extra.colonia : null;
  const plantillas = [
    ...(colonia
      ? [
          `${nombre}, ${colonia}, ${municipio}: precio hoy${MARCA}`,
          `${nombre}, ${colonia}, ${municipio}: precio hoy`,
          `${nombre}, ${colonia}, ${municipio}: precio`,
        ]
      : []),
    `${nombre} en ${municipio}: precio de gasolina hoy${MARCA}`,
    `${nombre}, ${municipio}: precio hoy${MARCA}`,
    `${nombre}, ${municipio}: precio hoy`,
    `${nombre}, ${municipio}`,
  ];
  const cabe = plantillas.find((t) => t.length <= MAX_TITULO);
  if (cabe) return cabe;
  const lugar = `, ${municipio}`;
  // Se recorta la calle y no el número, salvo que el número traiga media dirección.
  const conNumero = nombre.toLowerCase().endsWith(` ${numero.toLowerCase()}`);
  const cola =
    numero !== '' && numero.length <= MAX_NUMERO && conNumero
      ? nombre.slice(-numero.length - 1)
      : '';
  const recortarCalle = (max: number) =>
    `${recortar(nombre.slice(0, nombre.length - cola.length), max - cola.length)}${cola}`;
  const conMarca = MAX_TITULO - lugar.length - MARCA.length;
  if (conMarca >= MIN_NOMBRE) return `${recortarCalle(conMarca)}${lugar}${MARCA}`;
  // Un municipio muy largo también se recorta: el nombre no baja de MIN_NOMBRE.
  const calle = recortarCalle(Math.max(MIN_NOMBRE, MAX_TITULO - lugar.length));
  return `${calle}${recortar(lugar, MAX_TITULO - calle.length)}`;
}

/** La primera plantilla que cabe en MAX_TITULO; si ninguna, la última recortada. */
function primeraQueCabe(plantillas: string[]): string {
  const cabe = plantillas.find((t) => t.length + MARCA.length <= MAX_TITULO);
  return `${cabe ?? recortar(plantillas.at(-1)!, MAX_TITULO - MARCA.length)}${MARCA}`;
}

export function tituloMunicipio(municipio: string, estado: string): string {
  return primeraQueCabe([
    `Gasolineras en ${municipio}, ${estado}: precios de hoy`,
    `Gasolineras en ${municipio}: precios de hoy`,
    `Gasolineras en ${municipio}`,
  ]);
}

export function tituloEstado(estado: string): string {
  return primeraQueCabe([`Gasolineras en ${estado}: precios de hoy`, `Gasolineras en ${estado}`]);
}

/** « Dato de la CNE del 23 de diciembre de 2026.», o nada si todavía no hay carga. */
function delDato(fecha: string, cola = '.'): string {
  return fecha ? ` Dato de la CNE del ${fechaLarga(fecha)}${cola}` : '';
}

export function descripcionFicha(d: {
  nombre: string;
  municipio: string;
  regular: number | null;
  fecha: string;
}): string {
  const precio = d.regular === null ? '' : ` Regular a ${pesos(d.regular)}.`;
  return `Precio de gasolina y diésel en ${d.nombre}, ${d.municipio}.${precio}${delDato(d.fecha, ', comparado con las cercanas.')}`;
}

/** La más barata; si no hay o está en duda, el promedio: la descripción lleva una cifra real. */
function cifra(minimo: number | null, promedio: number | null): string {
  if (minimo !== null) return ` La regular más barata, a ${pesos(minimo)}.`;
  return promedio === null ? '' : ` La regular promedia ${pesos(promedio)}.`;
}

const gasolineras = (n: number) => `${n} ${n === 1 ? 'gasolinera' : 'gasolineras'}`;

export function descripcionMunicipio(d: {
  municipio: string;
  estado: string;
  n: number;
  minimo: number | null;
  promedio: number | null;
  fecha: string;
}): string {
  return `${gasolineras(d.n)} en ${d.municipio}, ${d.estado}, con su precio de hoy.${cifra(d.minimo, d.promedio)}${delDato(d.fecha)}`;
}

export function descripcionEstado(d: {
  estado: string;
  n: number;
  minimo: number | null;
  promedio: number | null;
  fecha: string;
}): string {
  return `Precios de gasolina en ${gasolineras(d.n)} de ${d.estado}, por municipio.${cifra(d.minimo, d.promedio)}${delDato(d.fecha)}`;
}

/** Más corto que el de las páginas de datos: Google recorta hacia los 65 caracteres. */
export function tituloGuia(marca: string, conPortal = true): string {
  const que = conPortal ? 'portal y requisitos' : 'pasos y requisitos';
  const largo = `Cómo facturar gasolina ${marca}: ${que}${MARCA}`;
  return largo.length <= 65 ? largo : `Facturar gasolina ${marca}: ${que}${MARCA}`;
}

/** Sin portal único (Pemex), ni el título ni la descripción lo prometen. */
export const descripcionGuia = (marca: string, plazo: string | null, conPortal = true) =>
  `Factura tu carga en ${marca}: ${conPortal ? 'portal oficial, datos que pide y pasos' : 'a quién pedirla, qué datos llevar y pasos'}.${plazo ? ` Plazo: ${plazo.toLowerCase()}.` : ''} Verificado en el sitio de la marca.`;

export const TITULO_MARCAS = `Precios de gasolina por marca, hoy${MARCA}`;

export const tituloMarca = (marca: string) =>
  `Gasolineras ${marca}: precios de hoy en México${MARCA}`;

export function descripcionMarca(d: {
  marca: string;
  n: number;
  promedio: number | null;
  fecha: string;
}): string {
  const p = d.promedio === null ? '' : ` La regular promedia ${pesos(d.promedio)}.`;
  return `Precio de la gasolina en ${gasolineras(d.n)} que identificamos como ${d.marca}, por estado.${p}${delDato(d.fecha)}`;
}

export const TITULO_CALCULADORA = `¿Cuánto cuesta llenar el tanque? Calculadora${MARCA}`;

export const descripcionCalculadora = (
  litros: number,
  centavos: number | undefined,
  fecha: string | null,
) =>
  centavos !== undefined && fecha
    ? `Llenar ${litros} litros de regular cuesta ${pesos(centavos * litros)} en promedio en México al ${fechaLarga(fecha)}. Calcula el tuyo por estado y combustible.`
    : 'Calcula cuánto cuesta llenar tu tanque de regular, premium o diésel con el precio promedio de tu estado.';

export const TITULO_FUENTES = `De dónde salen los precios de la gasolina${MARCA}`;

export const DESCRIPCION_FUENTES =
  'Los precios son los que cada gasolinera reporta a la Comisión Nacional de Energía. Cómo los revisamos, cómo sale cada promedio y qué significa cada aviso.';

export const TITULO_PRECIO_2027 = `Precio de la gasolina en 2027: impuesto y promedio${MARCA}`;

export const descripcionPrecio2027 = (centavos: number | undefined, fecha: string | null) =>
  centavos !== undefined && fecha
    ? `La regular promedia ${pesos(centavos)} al ${fechaLarga(fecha)}. Cuánto sube el impuesto en 2027, hasta cuándo sigue el tope y cómo va el precio cada día.`
    : 'Cuánto sube el impuesto a la gasolina y al diésel en 2027, hasta cuándo sigue el tope y cómo va el precio promedio cada día.';

export const TITULO_VIAJE = `Calculadora de viaje: gasolina y casetas${MARCA}`;

export const DESCRIPCION_VIAJE =
  'Elige de dónde sales y a dónde vas: kilómetros, casetas y cuánto gastas de gasolina con el precio promedio de hoy. O escribe tus kilómetros.';

export const TITULO_GUIAS = `Guías cortas para cargar gasolina${MARCA}`;

export const DESCRIPCION_GUIAS =
  'Premium o regular, litros completos, cómo gastar menos y por qué cambia el precio en la frontera. Con fuentes oficiales y el precio de hoy.';

export const TITULO_NOTICIAS = `Noticias de la gasolina en México${MARCA}`;

export const DESCRIPCION_NOTICIAS =
  'Qué cambió en el precio, el impuesto, el tope y las casetas, con el documento oficial donde se publicó. Y cómo se movieron los precios esta semana.';

export const TITULO_SEMANA = `Precio de la gasolina esta semana en México${MARCA}`;

export const descripcionSemana = (centavos?: number, fecha?: string) =>
  centavos === undefined || !fecha
    ? 'Cuánto subió o bajó la gasolina en México esta semana, por combustible y por estado.'
    : `La regular promedia ${pesos(centavos)} al ${fechaLarga(fecha)}. Cuánto subió o bajó en la semana, por combustible y por estado.`;

export const TITULO_RUTAS = `Cuánto cuesta viajar por carretera: casetas y gasolina${MARCA}`;

export const DESCRIPCION_RUTAS =
  'Costo aproximado de las rutas más buscadas de México: kilómetros, casetas una por una y gasolina con el precio promedio de hoy.';

/** Google recorta hacia los 65 caracteres: antes que una ciudad se quita la marca del sitio. */
export function tituloRuta(de: string, a: string): string {
  const base = `De ${de} a ${a}: casetas y gasolina`;
  return base.length + MARCA.length <= 65 ? base + MARCA : base;
}

export function descripcionRuta(d: {
  nombres: string;
  km: number;
  casetas: number;
  total: number | null;
  fecha: string | null;
}): string {
  const total =
    d.total !== null && d.fecha
      ? ` Con gasolina, cerca de $${Math.round(d.total / 100).toLocaleString('en-US')} al ${fechaLarga(d.fecha)}.`
      : '';
  const cifras = `${d.nombres}: ${d.km.toLocaleString('en-US')} km y $${d.casetas.toLocaleString('en-US')} de casetas en automóvil.${total}`;
  const cierre = ' Tarifa de cada caseta, mapa y regreso.';
  // Google corta cerca de las 160 letras: con nombres largos se queda sin el cierre.
  return cifras.length + cierre.length <= 160 ? cifras + cierre : cifras;
}
