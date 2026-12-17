// Binding de D1 falso para las pruebas del sitio: la misma forma que `env.DB` en el Worker
// (prepare, bind, first, all, batch) sobre node:sqlite, con `rows_read` aproximado por consulta.
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

export interface SentenciaFalsa {
  sql: string;
  params: SQLInputValue[];
  bind(...params: unknown[]): SentenciaFalsa;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[]; meta: { rows_read: number } }>;
}

export function d1Binding(db: DatabaseSync) {
  const consultas: string[] = [];
  const correr = (s: SentenciaFalsa) => {
    consultas.push(s.sql);
    const filas = db.prepare(s.sql).all(...s.params) as unknown[];
    return { results: filas, meta: { rows_read: filas.length } };
  };
  const sentencia = (sql: string, params: SQLInputValue[] = []): SentenciaFalsa => ({
    sql,
    params,
    bind: (...p: unknown[]) => sentencia(sql, p as SQLInputValue[]),
    first: async <T>() => (correr(sentencia(sql, params)).results[0] as T | undefined) ?? null,
    all: async <T>() =>
      correr(sentencia(sql, params)) as { results: T[]; meta: { rows_read: number } },
  });
  return {
    consultas,
    prepare: (sql: string) => sentencia(sql),
    batch: async (lista: SentenciaFalsa[]) => lista.map((s) => correr(s)),
  };
}
