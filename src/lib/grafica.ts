// Gráfica escalonada del precio en el tiempo, como trazo SVG generado en servidor (RF-004).
// RN-02: un tramo fuera del rango válido no se dibuja y se cuenta en `omitidos`, para que la
// página diga que hubo un precio dudoso en lugar de pintarlo como una caída real.

export interface Tramo {
  desde: string;
  hasta: string;
  centavos: number;
}

export interface Lienzo {
  /** Rango válido en centavos (PRECIO_MIN_VALIDO y PRECIO_MAX_VALIDO por 100). */
  min: number;
  max: number;
  ancho: number;
  alto: number;
}

export interface Trazo {
  d: string;
  omitidos: number;
  minimo: number | null;
  maximo: number | null;
}

const dia = (f: string) => Date.parse(`${f.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const r = (n: number) => Math.round(n * 10) / 10;

export function trazoEscalonado(tramos: Tramo[], l: Lienzo): Trazo {
  const validos = tramos
    .filter((t) => t.centavos >= l.min && t.centavos <= l.max)
    .sort((a, b) => a.desde.localeCompare(b.desde));
  const omitidos = tramos.length - validos.length;
  if (validos.length === 0) return { d: '', omitidos, minimo: null, maximo: null };

  const x0 = dia(validos[0]!.desde);
  const x1 = Math.max(...validos.map((t) => dia(t.hasta)));
  const minimo = Math.min(...validos.map((t) => t.centavos));
  const maximo = Math.max(...validos.map((t) => t.centavos));
  // Un producto que apareció el mismo día del dato no tiene ancho que dibujar: queda el texto.
  if (x1 === x0) return { d: '', omitidos, minimo, maximo };
  const x = (f: string) => r(((dia(f) - x0) / (x1 - x0)) * l.ancho);
  // Sin variación, la línea va a media altura; con variación, el máximo arriba.
  const y = (c: number) =>
    r(maximo === minimo ? l.alto / 2 : l.alto - ((c - minimo) / (maximo - minimo)) * l.alto);

  let d = `M${x(validos[0]!.desde)} ${y(validos[0]!.centavos)}`;
  validos.forEach((t, i) => {
    // Un hueco (el producto no se reportó) corta la línea en lugar de unir los tramos.
    if (i > 0 && dia(t.desde) > dia(validos[i - 1]!.hasta)) d += `M${x(t.desde)} ${y(t.centavos)}`;
    else if (i > 0) d += `V${y(t.centavos)}`;
    d += `H${x(t.hasta)}`;
  });
  return { d, omitidos, minimo, maximo };
}

/** Desde cuándo vale el último precio, o null si nunca cambió. Los tramos van en orden de fecha. */
export function ultimoCambio(tramos: Tramo[]): string | null {
  const i = tramos.findLastIndex((t, k) => k > 0 && t.centavos !== tramos[k - 1]!.centavos);
  return i === -1 ? null : tramos[i]!.desde;
}

export interface PuntoDiario {
  fecha: string;
  centavos: number;
}

export interface LienzoDiario {
  ancho: number;
  alto: number;
  /**
   * El eje abarca al menos estos centavos, centrado: así un cambio de un centavo se ve pequeño y no
   * como una subida que cruza la gráfica.
   */
  rangoVisual?: number;
}

function escalaDiaria(p: PuntoDiario[], l: LienzoDiario) {
  const x0 = dia(p[0]!.fecha);
  const x1 = dia(p[p.length - 1]!.fecha);
  const minimo = Math.min(...p.map((q) => q.centavos));
  const maximo = Math.max(...p.map((q) => q.centavos));
  const rango = Math.max(maximo - minimo, l.rangoVisual ?? 0);
  const base = (maximo + minimo) / 2 - rango / 2;
  return {
    minimo,
    maximo,
    x: (f: string) => r(x1 === x0 ? 0 : ((dia(f) - x0) / (x1 - x0)) * l.ancho),
    y: (c: number) => r(rango === 0 ? l.alto / 2 : l.alto - ((c - base) / rango) * l.alto),
  };
}

/** Dónde cae cada día en el lienzo de `trazoDiario`, en el orden de `puntos` (por fecha). */
export function posicionesDiarias(
  puntos: PuntoDiario[],
  l: LienzoDiario,
): { x: number; y: number }[] {
  if (puntos.length === 0) return [];
  const e = escalaDiaria(puntos, l);
  return puntos.map((q) => ({ x: e.x(q.fecha), y: e.y(q.centavos) }));
}

/**
 * Línea de un valor por día (RF-005). Un día sin dato es un hueco: la línea se corta en vez de
 * unir los vecinos, y un día aislado queda como punto (`h0` con remate redondo).
 */
export function trazoDiario(
  puntos: PuntoDiario[],
  l: LienzoDiario,
): Pick<Trazo, 'd' | 'minimo' | 'maximo'> {
  if (puntos.length === 0) return { d: '', minimo: null, maximo: null };
  const p = [...puntos].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const { minimo, maximo, x, y } = escalaDiaria(p, l);
  const seguido = (i: number) =>
    i > 0 && i < p.length && dia(p[i]!.fecha) - dia(p[i - 1]!.fecha) === 1;
  const d = p
    .map((q, i) => {
      const xy = `${x(q.fecha)} ${y(q.centavos)}`;
      if (seguido(i)) return `L${xy}`;
      return seguido(i + 1) ? `M${xy}` : `M${xy}h0`;
    })
    .join('');
  return { d, minimo, maximo };
}

export interface ResumenTendencia {
  primero: PuntoDiario;
  ultimo: PuntoDiario;
  /** Centavos del último día menos los del primero. */
  diferencia: number;
  /** Días sin dato entre el primero y el último: la página lo dice, no solo corta la línea. */
  faltantes: number;
}

/** Lo que se dice de la tendencia (puntos en orden de fecha); null con menos de dos días. */
export function resumenTendencia(puntos: PuntoDiario[]): ResumenTendencia | null {
  const primero = puntos[0];
  const ultimo = puntos.at(-1);
  if (!primero || !ultimo || puntos.length < 2) return null;
  return {
    primero,
    ultimo,
    diferencia: ultimo.centavos - primero.centavos,
    faltantes: dia(ultimo.fecha) - dia(primero.fecha) + 1 - puntos.length,
  };
}
