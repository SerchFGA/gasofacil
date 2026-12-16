import type { Umbrales } from './tipos.ts';

const variacionPct = (hoy: number, antes: number) => (Math.abs(hoy - antes) * 100) / antes;

/** Si una compuerta falla, la ingesta aborta sin escribir nada. */
export function revisarCompuertas(
  c: {
    estaciones: number;
    anteriores: number | null;
    precios: number;
    enCuarentena: number;
    /** Estaciones en places hoy y en la última carga (un places truncado daría de baja a miles). */
    ubicaciones?: number;
    ubicacionesAnteriores?: number | null;
    /** Filas que escribiría esta corrida y las ya escritas en el mismo día UTC. */
    escrituras?: { estimadas: number; yaHoy: number };
  },
  u: Umbrales,
): { ok: boolean; motivos: string[] } {
  const motivos: string[] = [];
  if (c.anteriores !== null && c.anteriores > 0) {
    const variacion = variacionPct(c.estaciones, c.anteriores);
    if (variacion > u.variacionConteoPct) {
      motivos.push(
        `El número de estaciones cambió ${variacion.toFixed(1)}% (${c.anteriores} → ${c.estaciones}); el límite es ${u.variacionConteoPct}%.`,
      );
    }
  }
  if (c.ubicaciones !== undefined && c.ubicacionesAnteriores) {
    const variacion = variacionPct(c.ubicaciones, c.ubicacionesAnteriores);
    if (variacion > u.variacionConteoPct) {
      motivos.push(
        `El número de ubicaciones (places) cambió ${variacion.toFixed(1)}% (${c.ubicacionesAnteriores} → ${c.ubicaciones}); el límite es ${u.variacionConteoPct}%.`,
      );
    }
  }
  const total = c.precios + c.enCuarentena;
  if (total > 0) {
    const pct = (c.enCuarentena * 100) / total;
    if (pct > u.cuarentenaPct) {
      motivos.push(
        `La cuarentena es ${pct.toFixed(1)}% de los precios; el límite es ${u.cuarentenaPct}%.`,
      );
    }
  }
  if (c.escrituras) {
    const suma = c.escrituras.estimadas + c.escrituras.yaHoy;
    if (suma > u.limiteEscriturasDia) {
      motivos.push(
        `La corrida escribiría ${c.escrituras.estimadas} filas y hoy (UTC) ya van ${c.escrituras.yaHoy}; el límite de escrituras es ${u.limiteEscriturasDia}.`,
      );
    }
  }
  return { ok: motivos.length === 0, motivos };
}
