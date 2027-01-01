// Qué rutas no se publican (RN-02). Una sola basta para que el generador no escriba nada.

export interface LimitesRuta {
  CASETAS_RODEO_MAX: number;
  CASETAS_HOLGURA_KM: number;
  VIAJE_CASETAS_MAX: number;
  CASETAS_SENTIDO_MAX_PCT: number;
  CASETAS_SENTIDO_MAX_MIN: number;
  CASETAS_CAMINO_MAX_KM: number;
  VIAJE_KM_MAX: number;
}
export interface RutaRevisada {
  km: number;
  /** Kilómetros en línea recta. */
  recta: number;
  minutos: number;
  pesos: number | null;
}

/** El motivo para no publicarla, o `null` si está bien. */
export function porQueNo(r: Omit<RutaRevisada, 'minutos'> | null, n: LimitesRuta): string | null {
  if (!r) return 'sin ruta';
  if (r.pesos === null) return 'caseta sin tarifa';
  // Cada ciudad puede estar a esa distancia de su cruce. Escrito así, un dato que no es número no pasa.
  if (!(r.km >= 1 && r.km >= r.recta - 2 * n.CASETAS_CAMINO_MAX_KM))
    return `${r.km} km, menos que la línea recta`;
  if (r.km > n.VIAJE_KM_MAX) return `${Math.round(r.km)} km, de más`;
  if (!(r.pesos >= 0 && r.pesos <= n.VIAJE_CASETAS_MAX)) return `$${r.pesos} de casetas`;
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

/** Todo lo que impide publicar. Las llaves son `origen_destino`. */
export function fallasDe(rutas: Record<string, RutaRevisada | null>, n: LimitesRuta): string[] {
  return Object.entries(rutas).flatMap(([par, r]) => {
    const motivo = porQueNo(r, n);
    if (motivo) return [`${par}: ${motivo}`];
    const v = rutas[par.split('_').reverse().join('_')];
    if (!r || !v) return [];
    const fallas: string[] = [];
    if (sentidoRoto(r.minutos, v.minutos, n))
      fallas.push(`${par}: ${Math.round(r.minutos)} min y ${Math.round(v.minutos)} de regreso`);
    const suma = (r.pesos ?? 0) + (v.pesos ?? 0);
    if (suma > n.VIAJE_CASETAS_MAX) fallas.push(`${par}: $${suma} de ida y vuelta`);
    return fallas;
  });
}
