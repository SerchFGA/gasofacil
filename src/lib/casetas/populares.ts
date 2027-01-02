// El detalle de las rutas con página (T-021, RF-020). Lo arma scripts/casetas/generar.ts.

export interface Sentido {
  /** Sin tráfico ni paradas. */
  minutos: number;
  /** Otras ciudades de la lista por las que pasa, en orden. */
  pasa: string[];
  /** Pesos en automóvil, año de la tarifa y lugar en el mapa de estados. */
  casetas: [nombre: string, pesos: number, anio: number, x: number, y: number][];
}
