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
    });
  if (p.includes('SALTO_BRUSCO'))
    avisos.push({
      corto: '⚠ Cambio brusco',
      largo:
        '⚠ Cambio brusco: se movió mucho contra el dato anterior de la CNE, confírmalo en la estación',
    });
  if (producto !== 'diesel' && e.includes('PREMIUM_MENOR_REGULAR'))
    avisos.push({
      corto: '⚠ Premium menor que regular',
      largo:
        '⚠ En el dato de la CNE la premium sale más barata que la regular: uno de los dos puede ser un error de captura',
    });
  if (p.includes('SOBRE_TOPE'))
    avisos.push({ corto: 'Arriba del tope', largo: 'Arriba del tope voluntario de precio' });
  return avisos;
}

// Banderas de estación que dejan las coordenadas sin sentido (todas en (0, 0) el 2026-12-17).
const SIN_PUNTO = ['SIN_COORDENADAS', 'FUERA_DE_MEXICO'];

/** La estación tiene un punto que sirve para cercanas, navegación y `geo`. */
export function tienePunto(e: {
  lat: number | null;
  lon: number | null;
  banderas: string | null;
}): boolean {
  return e.lat !== null && e.lon !== null && !lista(e.banderas).some((b) => SIN_PUNTO.includes(b));
}
