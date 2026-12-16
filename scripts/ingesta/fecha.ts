/**
 * Fecha del dato vigente de la CNE en un momento dado. La CNE publica a `horaPublicacion`
 * (HORA_PUBLICACION_CNE) de la Ciudad de México: antes de esa hora, el archivo vigente sigue
 * siendo el del día anterior. Así un intento tardío (por ejemplo a las 12:20 UTC) no fecha el
 * dato con el día siguiente.
 */
export function fechaCneDe(ahora: Date, horaPublicacion: number): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(ahora);
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value);
  const dia = new Date(Date.UTC(v('year'), v('month') - 1, v('day')));
  if (v('hour') < horaPublicacion) dia.setUTCDate(dia.getUTCDate() - 1);
  return dia.toISOString().slice(0, 10);
}
