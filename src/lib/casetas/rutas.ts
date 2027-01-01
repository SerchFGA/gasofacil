// Lee la tabla de rutas que arma scripts/casetas/generar.ts (RF-019). Corre en el teléfono.

export interface TablaRutas {
  fuente: string;
  edicion: number;
  /** Una tarifa de un año anterior a este es vieja. */
  tarifasDesde: number;
  ciudades: string[];
  /** De la ciudad del renglón a la de la columna. `null`: no hay ruta por tierra. */
  km: (number | null)[][];
  pesos: (number | null)[][];
  /** «1» donde alguna caseta trae una tarifa vieja. */
  viejas: string[];
}
export interface Ruta {
  km: number;
  pesos: number;
  vieja: boolean;
}

export function rutaEntre(t: TablaRutas, de: string, a: string): Ruta | null {
  const [i, j] = [t.ciudades.indexOf(de), t.ciudades.indexOf(a)];
  const km = t.km[i]?.[j] ?? null;
  const pesos = t.pesos[i]?.[j] ?? null;
  return km === null || pesos === null ? null : { km, pesos, vieja: t.viejas[i]![j] === '1' };
}
