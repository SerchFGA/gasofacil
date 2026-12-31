// Base de prueba de las alertas (T-015): un municipio con tres gasolineras, dos días cargados y las
// páginas ya purgadas. Razones sociales y suscripciones inventadas.
import type { DatabaseSync } from 'node:sqlite';
import { aBase64url } from '../../../src/lib/push/base64url';
import { d1Binding } from './d1-binding';
import { baseHasta } from './migraciones';

export const AYER = '2026-12-29';
export const HOY = '2026-12-30';
export const CARGA_AYER = '2026-12-30T00:25:00.000Z';
export const CARGA = '2026-12-31T00:25:00.000Z';
/** 18:45 en la Ciudad de México. */
export const AHORA = new Date('2026-12-31T00:45:00Z');
/** Llave pública y `auth` del ejemplo del RFC 8291. */
export const LLAVES = {
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};

export function baseAlertas(): DatabaseSync {
  const db = baseHasta('0007_alertas.sql');
  db.exec(`
    INSERT INTO entidades VALUES ('02', 'Baja California', 'baja-california');
    INSERT INTO municipios VALUES ('02004', '02', '004', 'Tijuana', 'tijuana');
    INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada, cargada_en) VALUES
      ('${AYER}', 'a', 'b', 'cargada', 3, 5, 0, 0, 'x', '${CARGA_AYER}'),
      ('${HOY}', 'c', 'd', 'cargada', 3, 5, 0, 0, 'x', '${CARGA}');
    UPDATE version_datos SET valor = 'v2', actualizada = '2026-12-31T00:30:00.000Z';
    INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada) VALUES
      (1, 'PL/1/EXP/ES/2015', 'EMPRESA INVENTADA', 32.5, -117, '02', '004', '2026-12-01', '2026-12-01'),
      (2, 'PL/2/EXP/ES/2015', 'EMPRESA INVENTADA', 32.5, -117, '02', '004', '2026-12-01', '2026-12-01'),
      (3, 'PL/3/EXP/ES/2015', 'EMPRESA INVENTADA', 32.5, -117, '02', '004', '2026-12-01', '2026-12-01');
    INSERT INTO direcciones (place_id, edicion, eval_lat, eval_lon, eval_baja, eval_mun, distancia, tipo_vial, calle, numero, tipo_asent, colonia, cp)
      VALUES (1, 'denue-2026-05-v4', 32.5, -117, 0, '02004', 10, 'AVENIDA', 'BENITO JUAREZ', '107', 'COLONIA', 'CENTRO', '22000');
    INSERT INTO precios_actuales (place_id, producto, centavos, desde) VALUES
      (1, 'regular', 2300, '2026-12-15'), (2, 'regular', 2310, '2026-12-15'),
      (3, 'regular', 2320, '2026-12-15'), (1, 'premium', 2900, '2026-12-15'),
      (1, 'diesel', 2700, '2026-12-15');
    INSERT INTO agregados_diarios (ambito, clave, producto, fecha_cne, minimo, mediana, promedio, n)
      VALUES ('municipio', '02004', 'regular', '${HOY}', 2200, 2310, 2310, 10);
  `);
  return db;
}

/** El precio de una gasolinera cambia en una fecha, como lo escribe la ingesta. */
export function cambiar(
  db: DatabaseSync,
  id: number,
  centavos: number,
  desde = HOY,
  banderas = '',
  producto = 'regular',
) {
  db.prepare(
    `INSERT INTO periodos_precio (place_id, producto, desde, hasta, centavos)
     SELECT place_id, producto, desde, ?, centavos FROM precios_actuales WHERE place_id = ? AND producto = ?`,
  ).run(desde, id, producto);
  db.prepare(
    'UPDATE precios_actuales SET centavos = ?, desde = ?, banderas = ? WHERE place_id = ? AND producto = ?',
  ).run(centavos, desde, banderas, id, producto);
}

export const idDe = (n: number) => String(n).padStart(64, '0');
export const direccion = (n: number, host = 'fcm.googleapis.com') =>
  `https://${host}/fcm/send/${n}`;

export function suscribir(
  db: DatabaseSync,
  n: number,
  seguidas: number[],
  o: { host?: string; producto?: string; avisada?: string; carga?: string; intentos?: number } = {},
) {
  db.prepare('INSERT INTO suscripciones_push VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    idDe(n),
    direccion(n, o.host),
    LLAVES.p256dh,
    LLAVES.auth,
    o.producto ?? 'regular',
    o.avisada ?? '2026-12-20',
    o.carga ?? CARGA_AYER,
    o.intentos ?? 0,
  );
  for (const p of seguidas) db.prepare('INSERT INTO seguidas_push VALUES (?, ?)').run(idDe(n), p);
}

export const filas = (db: DatabaseSync) =>
  db.prepare('SELECT id, producto, avisada, carga, intentos FROM suscripciones_push').all() as {
    id: string;
    producto: string;
    avisada: string;
    carga: string;
    intentos: number;
  }[];

export const d1 = (db: DatabaseSync) => d1Binding(db) as never;

/** Un par nuevo en cada corrida: ninguna llave escrita en el repositorio. */
export async function parDePrueba(): Promise<{ privada: string; publica: string }> {
  const par = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  return {
    privada: JSON.stringify(await crypto.subtle.exportKey('jwk', par.privateKey)),
    publica: aBase64url(
      new Uint8Array((await crypto.subtle.exportKey('raw', par.publicKey)) as ArrayBuffer),
    ),
  };
}
