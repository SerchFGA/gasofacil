/**
 * Convierte el texto de precio de la CNE (`"27"`, `"27.9"`, `"22.95"`) a centavos enteros
 * sin pasar por números con decimales. Devuelve null si el texto no es un precio válido
 * (incluido 0: un precio en cero va a cuarentena en lugar de romper la carga).
 */
export function aCentavos(texto: string): number | null {
  const m = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(texto.trim());
  if (!m) return null;
  const enteros = Number(m[1]);
  const decimales = Number((m[2] ?? '').padEnd(2, '0'));
  const centavos = enteros * 100 + decimales;
  return centavos > 0 ? centavos : null;
}
