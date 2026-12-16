// D1 falso para las pruebas: un fetch que ejecuta las sentencias en node:sqlite e impone los
// límites de D1 (100 parámetros por sentencia, batch atómico), con fallas a pedido.
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

export interface Peticion {
  sentencias: { sql: string; params: SQLInputValue[] }[];
}

/** D1 falso: batch atómico sobre SQLite, límite de 100 parámetros y fallas a pedido. */
export function d1Falso(db: DatabaseSync, opciones: { fallarEn?: number; mensaje?: string } = {}) {
  const peticiones: Peticion[] = [];
  const fetchFalso = async (_url: string | URL | Request, init?: RequestInit) => {
    const cuerpo = JSON.parse(String(init?.body)) as {
      sql?: string;
      params?: SQLInputValue[];
      batch?: { sql: string; params?: SQLInputValue[] }[];
    };
    const sentencias = cuerpo.batch ?? [{ sql: cuerpo.sql!, params: cuerpo.params ?? [] }];
    peticiones.push({
      sentencias: sentencias.map((s) => ({ sql: s.sql, params: s.params ?? [] })),
    });
    const error = (code: number, message: string) =>
      new Response(JSON.stringify({ success: false, errors: [{ code, message }], result: null }), {
        status: 400,
      });
    if (opciones.fallarEn === peticiones.length)
      return error(7500, opciones.mensaje ?? 'falla simulada');
    if (sentencias.some((s) => (s.params ?? []).length > 100))
      return error(7500, 'too many SQL variables');
    const result: unknown[] = [];
    db.exec('BEGIN');
    try {
      for (const s of sentencias) {
        const st = db.prepare(s.sql);
        if (/^\s*SELECT/i.test(s.sql)) {
          result.push({
            results: st.all(...(s.params ?? [])),
            meta: { rows_written: 0 },
            success: true,
          });
        } else {
          const r = st.run(...(s.params ?? []));
          result.push({ results: [], meta: { rows_written: Number(r.changes) }, success: true });
        }
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      return error(7500, (e as Error).message);
    }
    return new Response(JSON.stringify({ success: true, errors: [], result }), { status: 200 });
  };
  return { fetch: fetchFalso as typeof fetch, peticiones };
}
