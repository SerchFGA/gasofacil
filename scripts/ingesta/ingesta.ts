import { createHash } from 'node:crypto';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { calcularCambios } from './cambios.ts';
import { revisarCompuertas } from './compuertas.ts';
import { fusionarPrecios } from './fusionar.ts';
import { parsearPrecios, parsearUbicaciones } from './parsear.ts';
import { PRODUCTOS, type PreciosEstacion, type Umbrales } from './tipos.ts';
import { banderasDeEstacion } from './validar.ts';

export interface Sentencia {
  sql: string;
  params: SQLInputValue[];
}

/** Lo que la ingesta necesita saber de la base antes de planear. */
export interface EstadoPrevio {
  fechaYaCargada: boolean;
  ultimaIngesta: { sha256Precios: string; estaciones: number } | null;
  preciosActuales: Map<number, PreciosEstacion>;
}

export interface Resumen {
  estado: 'cargada' | 'ya-cargada' | 'sin-cambio' | 'abortada';
  fechaCne: string;
  estaciones: number;
  precios: number;
  cambios: number;
  enCuarentena: number;
  motivos: string[];
}

const sha256 = (texto: string) => createHash('sha256').update(texto).digest('hex');

/**
 * Núcleo puro de la ingesta: con los archivos del día y el estado previo, decide qué escribir.
 * No toca la base; el adaptador (SQLite local hoy, D1 en T-006) ejecuta las sentencias en una
 * sola transacción.
 */
export function planificarIngesta(
  entrada: {
    preciosXml: string;
    ubicacionesXml: string;
    fechaCne: string;
    umbrales: Umbrales;
    ahora: Date;
  },
  previo: EstadoPrevio,
): { resumen: Resumen; sentencias: Sentencia[] } {
  const { preciosXml, ubicacionesXml, fechaCne, umbrales, ahora } = entrada;
  const shaPrecios = sha256(preciosXml);
  const shaUbicaciones = sha256(ubicacionesXml);
  const { precios, cuarentena } = fusionarPrecios(parsearPrecios(preciosXml));
  const ubicaciones = parsearUbicaciones(ubicacionesXml);
  const totalPrecios = [...precios.values()].reduce((n, p) => n + Object.keys(p).length, 0);
  const base: Resumen = {
    estado: 'cargada',
    fechaCne,
    estaciones: precios.size,
    precios: totalPrecios,
    cambios: 0,
    enCuarentena: cuarentena.length,
    motivos: [],
  };

  if (previo.fechaYaCargada) return { resumen: { ...base, estado: 'ya-cargada' }, sentencias: [] };
  if (previo.ultimaIngesta?.sha256Precios === shaPrecios) {
    return { resumen: { ...base, estado: 'sin-cambio' }, sentencias: [] };
  }
  const compuertas = revisarCompuertas(
    {
      estaciones: precios.size,
      anteriores: previo.ultimaIngesta?.estaciones ?? null,
      precios: totalPrecios,
      enCuarentena: cuarentena.length,
    },
    umbrales,
  );
  if (!compuertas.ok) {
    return {
      resumen: { ...base, estado: 'abortada', motivos: compuertas.motivos },
      sentencias: [],
    };
  }

  const momento = ahora.toISOString();
  const sentencias: Sentencia[] = [];

  // Estaciones: solo se actualiza la fila si algo cambió (cada fila escrita cuenta en D1).
  for (const u of ubicaciones) {
    const b = banderasDeEstacion(
      { precios: precios.get(u.placeId) ?? {}, ubicacion: u, anteriores: {} },
      umbrales,
    );
    sentencias.push({
      sql: `INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, banderas, alta, actualizada)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (place_id) DO UPDATE SET
              permiso = excluded.permiso, razon_social = excluded.razon_social,
              lat = excluded.lat, lon = excluded.lon, banderas = excluded.banderas,
              actualizada = excluded.actualizada
            WHERE estaciones.permiso IS NOT excluded.permiso
               OR estaciones.razon_social IS NOT excluded.razon_social
               OR estaciones.lat IS NOT excluded.lat OR estaciones.lon IS NOT excluded.lon
               OR estaciones.banderas IS NOT excluded.banderas`,
      params: [
        u.placeId,
        u.permiso,
        u.razonSocial,
        u.lat,
        u.lon,
        b.estacion.join(','),
        momento,
        momento,
      ],
    });
  }

  // Precios: solo los que cambiaron, con sus banderas, al historial y al precio vigente.
  const ubicPorId = new Map(ubicaciones.map((u) => [u.placeId, u]));
  const cambios = calcularCambios(precios, previo.preciosActuales);
  const banderasPorEstacion = new Map<number, ReturnType<typeof banderasDeEstacion>>();
  for (const c of cambios) {
    let b = banderasPorEstacion.get(c.placeId);
    if (!b) {
      b = banderasDeEstacion(
        {
          precios: precios.get(c.placeId)!,
          ubicacion: ubicPorId.get(c.placeId),
          anteriores: previo.preciosActuales.get(c.placeId) ?? {},
        },
        umbrales,
      );
      banderasPorEstacion.set(c.placeId, b);
    }
    const banderas = [...b.estacion, ...(b.producto[c.producto] ?? [])].join(',');
    sentencias.push({
      sql: `INSERT INTO cambios_precio (place_id, producto, fecha_cne, centavos) VALUES (?, ?, ?, ?)
            ON CONFLICT DO NOTHING`,
      params: [c.placeId, c.producto, fechaCne, c.centavos],
    });
    sentencias.push({
      sql: `INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (place_id, producto) DO UPDATE SET
              centavos = excluded.centavos, desde = excluded.desde, banderas = excluded.banderas`,
      params: [c.placeId, c.producto, c.centavos, fechaCne, banderas],
    });
  }

  for (const q of cuarentena) {
    sentencias.push({
      sql: `INSERT INTO cuarentena (place_id, producto, fecha_cne, motivo, valores) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT DO NOTHING`,
      params: [q.placeId, q.producto, fechaCne, q.motivo, q.valores.join('|')],
    });
  }

  const resumen: Resumen = { ...base, cambios: cambios.length };
  sentencias.push({
    sql: `INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
    params: [
      fechaCne,
      shaPrecios,
      shaUbicaciones,
      'cargada',
      resumen.estaciones,
      resumen.precios,
      resumen.cambios,
      resumen.enCuarentena,
      momento,
    ],
  });
  return { resumen, sentencias };
}

/** Lee el estado previo de una base SQLite local. */
export function leerEstadoPrevio(db: DatabaseSync, fechaCne: string): EstadoPrevio {
  const ya = db.prepare('SELECT 1 FROM ingestas WHERE fecha_cne = ?').get(fechaCne);
  const ultima = db
    .prepare('SELECT sha256_precios, estaciones FROM ingestas ORDER BY fecha_cne DESC LIMIT 1')
    .get() as { sha256_precios: string; estaciones: number } | undefined;
  const preciosActuales = new Map<number, PreciosEstacion>();
  const filas = db.prepare('SELECT place_id, producto, centavos FROM precios_actuales').all() as {
    place_id: number;
    producto: (typeof PRODUCTOS)[number];
    centavos: number;
  }[];
  for (const f of filas) {
    const p = preciosActuales.get(f.place_id) ?? {};
    p[f.producto] = f.centavos;
    preciosActuales.set(f.place_id, p);
  }
  return {
    fechaYaCargada: ya !== undefined,
    ultimaIngesta: ultima
      ? { sha256Precios: ultima.sha256_precios, estaciones: ultima.estaciones }
      : null,
    preciosActuales,
  };
}

/** Ingesta completa contra SQLite local: lee el estado, planea y escribe todo o nada. */
export function correrIngesta(entrada: {
  db: DatabaseSync;
  preciosXml: string;
  ubicacionesXml: string;
  fechaCne: string;
  umbrales: Umbrales;
  ahora: Date;
}): Resumen {
  const { db, ...resto } = entrada;
  const { resumen, sentencias } = planificarIngesta(resto, leerEstadoPrevio(db, resto.fechaCne));
  if (sentencias.length === 0) return resumen;
  db.exec('BEGIN');
  try {
    for (const s of sentencias) db.prepare(s.sql).run(...s.params);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return resumen;
}
