// Frases propias de cada estación, con sus datos (T-013, RF-004): si suele estar más barata o más
// cara que su municipio, cuánto ha cambiado, y su premium y diésel. Solo hechos contados: no hay
// umbral que decida qué es «barata». Lo que no tenga datos suficientes no se dice.
import type { PuntoDiario, Tramo } from './grafica';
import { fechaLarga, pesos } from './presentacion';

export interface DatosResumen {
  municipio: string;
  /** Fecha del dato de la CNE. */
  fecha: string;
  /** Precios de la regular en el tiempo; el vigente termina en `fecha`. Vacío si no se debe usar. */
  tramos: Tramo[];
  /** Promedio municipal de la regular por día. Vacío si sale de muy pocas estaciones. */
  promedios: PuntoDiario[];
  /** Premium y diésel de hoy con el promedio municipal. */
  hoy: { producto: 'premium' | 'diesel'; centavos: number; promedio: number }[];
  /** Rango válido en centavos (RN-02). */
  min: number;
  max: number;
  /** Días con dato que hacen falta para decir cómo suele estar (RESUMEN_MIN_DIAS). */
  minDias: number;
  /** Tan abajo del promedio de su día, un precio pasado es dudoso (ATIPICO_BAJO_PCT). */
  atipicoPct: number;
}

const NOMBRES = { premium: 'premium', diesel: 'diésel' } as const;
const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

/** El precio que valía un día: `[desde, hasta)`, y el vigente cuenta también en `ultimo`. */
export function precioEn(tramos: Tramo[], dia: string, ultimo: string): number | null {
  const t = tramos.findLast((x) => {
    const hasta = x.hasta.slice(0, 10);
    return x.desde.slice(0, 10) <= dia && (dia < hasta || (dia === ultimo && hasta === ultimo));
  });
  return t?.centavos ?? null;
}

function contraMunicipio(d: DatosResumen, tramos: Tramo[]): string | null {
  const difs = d.promedios.flatMap((p) => {
    const centavos = precioEn(tramos, p.fecha, d.fecha);
    return centavos === null ? [] : [centavos - p.centavos];
  });
  if (difs.length < d.minDias) return null;
  const abajo = difs.filter((x) => x < 0).length;
  const arriba = difs.filter((x) => x > 0).length;
  const igual = difs.length - abajo - arriba;
  const media = Math.round(difs.reduce((s, x) => s + x, 0) / difs.length);
  const promedio = `el promedio de ${d.municipio}`;
  const como =
    abajo === difs.length
      ? `siempre más barata que ${promedio}`
      : arriba === difs.length
        ? `siempre más cara que ${promedio}`
        : igual === difs.length
          ? `siempre igual que ${promedio}`
          : lista([
              abajo && `más barata que ${promedio} ${dias(abajo)}`,
              arriba && (abajo ? `más cara ${arriba}` : `más cara que ${promedio} ${dias(arriba)}`),
              igual && `igual ${igual}`,
            ]);
  const cuanto =
    media === 0 ? '' : `: ${pesos(Math.abs(media))} ${media < 0 ? 'menos' : 'más'}, en promedio`;
  return `En los últimos ${dias(difs.length)} con dato, su regular estuvo ${como}${cuanto}.`;
}

/** «a», «a y b», «a, b y c»; delante de «igual» la conjunción es «e». */
function lista(partes: (string | 0 | false)[]): string {
  const p = partes.filter(Boolean) as string[];
  if (p.length < 2) return p.join('');
  const ultima = p.pop()!;
  return `${p.join(', ')} ${/^i/i.test(ultima) ? 'e' : 'y'} ${ultima}`;
}

function cambio(tramos: Tramo[], completo: boolean): string | null {
  const primero = tramos[0]!;
  const ultimo = tramos.at(-1)!;
  const desde = `el ${fechaLarga(primero.desde)}`;
  const dif = ultimo.centavos - primero.centavos;
  if (dif !== 0)
    return (
      `Su regular ${dif > 0 ? 'subió' : 'bajó'} ${pesos(Math.abs(dif))} desde ${desde}: ` +
      `de ${pesos(primero.centavos)} a ${pesos(ultimo.centavos)}.`
    );
  // Hubo un precio que no se cuenta: «no ha cambiado» no sería cierto.
  if (!completo) return null;
  const cuesta = `Su regular cuesta ${pesos(ultimo.centavos)}`;
  return tramos.some((t) => t.centavos !== primero.centavos)
    ? `${cuesta}, lo mismo que ${desde}, aunque cambió en medio.`
    : `${cuesta} y no ha cambiado desde ${desde}.`;
}

function otros({ hoy, municipio }: DatosResumen): string | null {
  if (hoy.length === 0) return null;
  const que = `que el promedio de ${municipio}`;
  const partes = hoy.map((h, i) => {
    const dif = h.centavos - h.promedio;
    const cuanto = dif === 0 ? 'lo mismo' : `${pesos(Math.abs(dif))} ${dif < 0 ? 'menos' : 'más'}`;
    return i === 0
      ? `Su ${NOMBRES[h.producto]} cuesta ${cuanto} ${que}`
      : `su ${NOMBRES[h.producto]}, ${cuanto}`;
  });
  return `${partes.join(' y ')}.`;
}

/** Los periodos pasados no guardan banderas: aquí se juzgan contra el promedio de sus días (RN-02). */
const esAtipico = (t: Tramo, d: DatosResumen) =>
  d.promedios.some(
    (p) =>
      precioEn([t], p.fecha, d.fecha) !== null &&
      t.centavos * 100 <= p.centavos * (100 - d.atipicoPct),
  );

export function resumenEstacion(d: DatosResumen): string[] {
  const todos = [...d.tramos].sort((a, b) => a.desde.localeCompare(b.desde));
  const sirve = (t: Tramo) => t.centavos >= d.min && t.centavos <= d.max && !esAtipico(t, d);
  const tramos = todos.filter(sirve);
  // El de hoy se busca antes de descartar: si él es el raro, el anterior no puede ocupar su lugar.
  const vigente = todos.at(-1);
  const vende = vigente !== undefined && vigente.hasta.slice(0, 10) === d.fecha && sirve(vigente);
  return [
    vende && contraMunicipio(d, tramos),
    vende && cambio(tramos, tramos.length === todos.length),
    otros(d),
  ].filter((x): x is string => typeof x === 'string');
}
