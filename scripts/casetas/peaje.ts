// Cuánto se paga en las casetas por las que pasa una ruta (RF-019). La regla es la del documento
// técnico de la Red Nacional de Caminos, §4.4: la tarifa va por el par (plaza que cobra, plaza por la
// que se entró); en una abierta las dos son la misma.

export interface Plaza {
  id: number;
  nombre: string;
  /** El tramo de autopista que cobra. */
  seccion: string;
  /** Solo marca por dónde se entró: el cobro va en la salida. */
  entrada: boolean;
}
/** Plaza que cobra, plaza anterior, pesos. Negativo es una devolución. */
export type Tarifas = Map<number, Map<number, number>>;

/**
 * En un entronque la ruta puede tocar dos cabinas de la misma plaza, la del trayecto completo y la de un
 * tramo que ese ya incluye: se paga una, la mayor.
 */
function unaPorPlaza(plazas: readonly Plaza[], tarifas: Tarifas): Plaza[] {
  const propia = (p: Plaza) => tarifas.get(p.id)?.get(p.id);
  const quedan: Plaza[] = [];
  for (const p of plazas) {
    const u = quedan.at(-1);
    const [a, b] = [u && propia(u), propia(p)];
    if (a === undefined || b === undefined || u!.nombre !== p.nombre || u!.seccion !== p.seccion)
      quedan.push(p);
    else if (b > a) quedan[quedan.length - 1] = p;
  }
  return quedan;
}

export interface Cobro {
  plaza: Plaza;
  pesos: number;
}
/** Lo que se paga en cada caseta de la ruta, o `null` si una no tiene tarifa que aplique. */
export function cobrosDe(ruta: readonly Plaza[], tarifas: Tarifas): Cobro[] | null {
  const plazas = unaPorPlaza(ruta, tarifas);
  const cobros: Cobro[] = [];
  for (const [i, p] of plazas.entries()) {
    const suyas = tarifas.get(p.id);
    // La más reciente con tarifa para el par: una devolución se relaciona con una caseta abierta.
    const antes = plazas.slice(0, i).findLast((x) => x.id !== p.id && suyas?.has(x.id));
    const pesos = antes ? suyas!.get(antes.id) : (suyas?.get(p.id) ?? (p.entrada ? 0 : undefined));
    if (pesos === undefined) return null;
    cobros.push({ plaza: p, pesos });
  }
  return cobros;
}

/** Pesos de la ruta, o `null` si una caseta no tiene tarifa que aplique. */
export const sumarPeaje = (ruta: readonly Plaza[], tarifas: Tarifas): number | null =>
  cobrosDe(ruta, tarifas)?.reduce((s, c) => s + c.pesos, 0) ?? null;
