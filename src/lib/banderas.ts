// RF-003 y RN-02: el aviso que lleva en las páginas cada bandera que escribe la ingesta
// (scripts/ingesta/validar.ts). Todo dato marcado se muestra con su aviso. Solo FUERA_DE_RANGO
// sale además de promedios, posición, mínimo y orden, y pierde su semáforo (decisión de Sergio
// del 2026-12-17); las demás banderas cuentan en todo y solo agregan el aviso.

export type Producto = 'regular' | 'premium' | 'diesel';

export interface Aviso {
  /** Para las listas, junto al precio. */
  corto: string;
  /** Para el letrero de la ficha. */
  largo: string;
  /** El dato puede estar mal; arriba del tope no lo es: el precio es cierto, solo es caro. */
  duda: boolean;
}

function lista(banderas: string | null | undefined): string[] {
  return (banderas ?? '').split(',').filter(Boolean);
}

/** El precio sale de promedios, posición, mínimo y orden, y no lleva semáforo. */
export function fueraDeRango(banderas: string | null | undefined): boolean {
  return lista(banderas).includes('FUERA_DE_RANGO');
}

/** Los avisos de un precio, con las banderas del precio y las de su estación. */
export function avisosPrecio(
  producto: Producto,
  banderasPrecio: string | null | undefined,
  banderasEstacion: string | null | undefined,
): Aviso[] {
  const p = lista(banderasPrecio);
  const e = lista(banderasEstacion);
  const avisos: Aviso[] = [];
  if (p.includes('FUERA_DE_RANGO'))
    avisos.push({
      corto: '⚠ Dudoso',
      largo: '⚠ Precio dudoso: fuera del rango normal, revísalo en la estación',
      duda: true,
    });
  if (p.includes('SALTO_BRUSCO'))
    avisos.push({
      corto: '⚠ Cambio brusco',
      largo:
        '⚠ Cambio brusco: se movió mucho contra el dato anterior de la CNE, confírmalo en la estación',
      duda: true,
    });
  if (producto !== 'diesel' && e.includes('PREMIUM_MENOR_REGULAR'))
    avisos.push({
      corto: '⚠ Premium menor que regular',
      largo:
        '⚠ En el dato de la CNE la premium sale más barata que la regular: uno de los dos puede ser un error de captura',
      duda: true,
    });
  if (p.includes('SOBRE_TOPE'))
    avisos.push({
      corto: 'Arriba del tope',
      largo: 'Arriba del tope voluntario de precio',
      duda: false,
    });
  return avisos;
}

/**
 * Algún aviso pone en duda el dato. Donde no cabe el aviso (la meta descripción que copia el
 * buscador) ese precio no se escribe (RN-02).
 */
export function hayDuda(avisos: Aviso[]): boolean {
  return avisos.some((a) => a.duda);
}

/** Los avisos de un mínimo dentro de una frase: « (⚠ Cambio brusco)», o nada. */
export function avisosEnFrase(avisos: Aviso[]): string {
  return avisos.length ? ` (${avisos.map((a) => a.corto).join(', ')})` : '';
}

// Banderas de estación que dejan las coordenadas sin sentido (todas en (0, 0) el 2026-12-17) o
// viejas: SIN_UBICACION conserva el último punto de una estación que la CNE ya no ubica.
const SIN_PUNTO = ['SIN_COORDENADAS', 'FUERA_DE_MEXICO', 'SIN_UBICACION'];

/** La estación tiene un punto que sirve para cercanas, navegación y `geo`. */
export function tienePunto(e: {
  lat: number | null;
  lon: number | null;
  banderas: string | null;
}): boolean {
  return e.lat !== null && e.lon !== null && !lista(e.banderas).some((b) => SIN_PUNTO.includes(b));
}
