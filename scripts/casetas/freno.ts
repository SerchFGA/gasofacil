// Qué rutas no se publican (RN-02). Una sola basta para que el generador no escriba nada.

export interface LimitesRuta {
  CASETAS_RODEO_MAX: number;
  CASETAS_HOLGURA_KM: number;
  VIAJE_CASETAS_MAX: number;
  CASETAS_SENTIDO_MAX_PCT: number;
  CASETAS_SENTIDO_MAX_MIN: number;
}

/** El motivo para no publicarla, o `null` si está bien. `recta`: kilómetros en línea recta. */
export function porQueNo(
  r: { km: number; recta: number; pesos: number | null } | null,
  n: LimitesRuta,
): string | null {
  if (!r) return 'sin ruta';
  if (r.pesos === null) return 'caseta sin tarifa';
  if (r.pesos < 0 || r.pesos > n.VIAJE_CASETAS_MAX) return `$${r.pesos} de casetas`;
  if (r.km > r.recta * n.CASETAS_RODEO_MAX + n.CASETAS_HOLGURA_KM)
    return `${Math.round(r.km)} km, rodeo`;
  return null;
}

/** Ida y vuelta muy distintas en tiempo: casi siempre es un tramo dibujado al revés. */
export function sentidoRoto(ida: number, vuelta: number, n: LimitesRuta): boolean {
  const de = Math.abs(ida - vuelta);
  return (
    de > n.CASETAS_SENTIDO_MAX_MIN && de > (Math.min(ida, vuelta) * n.CASETAS_SENTIDO_MAX_PCT) / 100
  );
}
