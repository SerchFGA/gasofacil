// Purga de la caché de páginas por marcador (T-013 bloque 2, ADR-15). Zona de producción: lo llama
// el cron de src/worker.ts. Lógica pura: recibe la base y la función de purga, así se prueba sin
// `cloudflare:workers`. Solo lee y escribe `version_datos`; nunca `estaciones` (RN-03).

/** Lo mínimo del binding de D1 que usa la purga. */
export interface BaseVersion {
  prepare(sql: string): {
    bind(...valores: unknown[]): { run(): Promise<unknown> };
    all<T>(): Promise<{ results: T[] }>;
  };
}

export type Purgar = (opciones: { tags: string[] }) => Promise<{ success: boolean }>;

/** Sin datos, para el registro del cron: qué pasó, nunca SQL ni valores. */
export type ResultadoPurga = 'sin-cambio' | 'purgada' | 'purga-rechazada' | 'error';

const LEER = 'SELECT clave, valor FROM version_datos';
const GUARDAR = "UPDATE version_datos SET valor = ?1, actualizada = ?2 WHERE clave = 'purgada'";

/**
 * Purga la etiqueta `datos` si la versión publicada no es la última purgada. Guarda como purgada
 * la versión que leyó antes de purgar (si la ingesta publica otra durante la purga, el siguiente
 * tick la ve), y solo si la purga respondió bien: si falla, el siguiente tick reintenta. Nunca
 * lanza: un error (D1, la tabla sin la 0006 o la purga) se devuelve como `error` para que el cron no reviente.
 */
export async function purgarSiCambio(
  db: BaseVersion,
  purgar: Purgar,
  ahora: Date,
): Promise<ResultadoPurga> {
  try {
    const { results } = await db.prepare(LEER).all<{ clave: string; valor: string }>();
    const v = Object.fromEntries(results.map((f) => [f.clave, f.valor]));
    if (v.publicada === undefined || v.purgada === undefined) return 'error';
    if (v.publicada === v.purgada) return 'sin-cambio';
    const r = await purgar({ tags: ['datos'] });
    if (!r.success) return 'purga-rechazada';
    await db.prepare(GUARDAR).bind(v.publicada, ahora.toISOString()).run();
    return 'purgada';
  } catch {
    return 'error';
  }
}
