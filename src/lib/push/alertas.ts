// Alta, cambio y baja de los avisos de precio: `/api/alertas/` (T-015, RF-011). Es pública y sin
// cuentas, así que primero se valida todo lo barato, después los topes y solo al final se firma y se
// sale a la red. Datos personales: ninguna respuesta dice qué hay guardado y nada va al registro.
// El 403 dice que esa dirección ya existe, pero solo a quien ya la conoce, y la dirección es secreta.
import parametros from '../../../config/parametros.json';
import type { Producto } from '../banderas';
import type { BaseDatos } from '../datos/consultas';
import { CONSULTAS_AVISAR } from './avisar';
import type { LlavesNavegador } from './cifrado';
import { enviar, type Pedir } from './enviar';
import { esDireccionDeAvisos, leerLlaves } from './suscripcion';
import { firmador } from './vapid';

export interface Entorno {
  db: BaseDatos;
  privada: string | undefined;
  publica: string;
  activas: boolean;
  ahora: Date;
  pedir: Pedir;
}

const PERMISO = /^[a-z0-9-]{4,40}$/;
const PRODUCTOS: readonly unknown[] = ['regular', 'premium', 'diesel'];
/** Dos altas a la vez con la misma dirección: solo cuenta la que quedó guardada. */
const SUYA = 'EXISTS (SELECT 1 FROM suscripciones_push WHERE id = ?1 AND auth = ?2)';
const BIENVENIDA = {
  titulo: 'Avisos activados',
  cuerpo: 'Te avisaremos cuando baje el precio en una de tus gasolineras.',
};

const responder = (status: number) =>
  new Response(null, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });

export async function atender(pedido: Request, e: Entorno): Promise<Response> {
  try {
    return responder(await resolver(pedido, e));
  } catch {
    // Sin registro a propósito: el mensaje de un error puede traer parte de la dirección.
    return responder(503);
  }
}

async function resolver(pedido: Request, e: Entorno): Promise<number> {
  const baja = pedido.method === 'DELETE';
  if (!baja && pedido.method !== 'PUT') return 405;
  // Frena a otro sitio web, no a un programa: contra eso están los topes.
  if (pedido.headers.get('Origin') !== new URL(pedido.url).origin) return 403;
  if (!/^application\/json\b/i.test(pedido.headers.get('Content-Type') ?? '')) return 415;

  const texto = await leerCuerpo(pedido);
  if (texto === null) return 413;
  const datos = objeto(texto);
  if (!datos || !esDireccionDeAvisos(datos.endpoint)) return 400;
  const lista = baja ? [] : seguidasDe(datos);
  if (!lista) return 400;
  const keys = await leerLlaves(datos.keys);
  if (!keys) return 400;

  const id = await huella(datos.endpoint);
  const guardada = await e.db
    .prepare('SELECT auth FROM suscripciones_push WHERE id = ?1')
    .bind(id)
    .first<{ auth: string }>();
  // Se comparan las huellas: así el tiempo de respuesta no dice qué tanto se parece.
  const suya = guardada !== null && (await huella(guardada.auth)) === (await huella(keys.auth));
  if (baja) {
    if (suya) await correr(e.db, 'DELETE FROM suscripciones_push WHERE id = ?1', id);
    return 204;
  }
  if (guardada && !suya) return 403;
  // Apagadas no hay altas, pero quien ya está puede quitar gasolineras y darse de baja.
  if (!guardada && (!e.activas || !e.privada || !e.publica)) return 503;

  const { results: estaciones } = await e.db
    .prepare(
      `SELECT MIN(e.place_id) AS place_id FROM json_each(?1) j
       CROSS JOIN estaciones_ubicacion e ON lower(replace(e.permiso, '/', '-')) = j.value
       WHERE e.baja IS NULL GROUP BY j.value`,
    )
    .bind(JSON.stringify(lista))
    .all<{ place_id: number }>();
  if (estaciones.length === 0) return 400;
  const producto = datos.producto as Producto;
  const seguir = [
    e.db
      .prepare(`DELETE FROM seguidas_push WHERE suscripcion = ?1 AND ${SUYA}`)
      .bind(id, keys.auth),
    e.db
      .prepare(`INSERT INTO seguidas_push SELECT ?1, value FROM json_each(?3) WHERE ${SUYA}`)
      .bind(id, keys.auth, JSON.stringify(estaciones.map((f) => f.place_id))),
  ];
  if (guardada) {
    await e.db.batch([
      e.db.prepare('UPDATE suscripciones_push SET producto = ?2 WHERE id = ?1').bind(id, producto),
      ...seguir,
    ]);
    return 204;
  }
  return alta({ endpoint: datos.endpoint, ...keys }, e, async (fecha, carga) => {
    await e.db.batch([
      e.db
        .prepare(
          `INSERT INTO suscripciones_push (id, endpoint, p256dh, auth, producto, avisada, carga)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT (id) DO NOTHING`,
        )
        .bind(id, datos.endpoint, keys.p256dh, keys.auth, producto, fecha, carga),
      ...seguir,
    ]);
  });
}

/** Solo se guarda si el servicio acepta el aviso de prueba: así no entran direcciones inventadas. */
async function alta(
  destino: LlavesNavegador & { endpoint: string },
  e: Entorno,
  guardar: (fecha: string, carga: string) => Promise<void>,
): Promise<number> {
  const ultima = await e.db
    .prepare(CONSULTAS_AVISAR.carga)
    .first<{ fecha_cne: string; cargada_en: string | null }>();
  if (!ultima?.cargada_en) return 503;
  const dia = e.ahora.toISOString().slice(0, 10);
  await correr(e.db, 'DELETE FROM altas_push WHERE dia < ?1', dia);
  const { results } = await e.db
    .prepare(
      `INSERT INTO altas_push (dia, altas) VALUES (?1, 1)
       ON CONFLICT (dia) DO UPDATE SET altas = altas + 1 WHERE altas < ?2 RETURNING altas`,
    )
    .bind(dia, parametros.ALERTAS_ALTAS_DIA)
    .all();
  if (results.length === 0) return 503;
  // Contar recorre la tabla: va después del tope del día.
  const total = await e.db
    .prepare('SELECT COUNT(*) AS n FROM suscripciones_push')
    .first<{ n: number }>();
  if (total!.n >= parametros.ALERTAS_MAX_SUSCRIPCIONES) return 503;
  const firmar = await firmador(e.privada!, e.publica, e.ahora);
  if ((await enviar(destino, BIENVENIDA, firmar, e.pedir)) !== 'enviado') return 502;
  await guardar(ultima.fecha_cne, ultima.cargada_en);
  return 201;
}

const correr = (db: BaseDatos, sql: string, ...valores: unknown[]) =>
  db
    .prepare(sql)
    .bind(...valores)
    .all();

/** El cuerpo, contando lo que llega y no lo que dice la cabecera. Null si se pasa del tope. */
async function leerCuerpo(pedido: Request): Promise<string | null> {
  const lector = pedido.body?.getReader();
  if (!lector) return '';
  const decodificar = new TextDecoder();
  let texto = '';
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) return texto + decodificar.decode();
    total += value.length;
    if (total > parametros.ALERTAS_CUERPO_MAX_BYTES) {
      await lector.cancel();
      return null;
    }
    texto += decodificar.decode(value, { stream: true });
  }
}

function objeto(texto: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(texto);
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function seguidasDe({ producto, seguidas }: Record<string, unknown>): string[] | null {
  if (!PRODUCTOS.includes(producto) || !Array.isArray(seguidas)) return null;
  const lista = [...new Set(seguidas as unknown[])];
  if (lista.length === 0 || lista.length > parametros.ALERTAS_MAX_SEGUIDAS) return null;
  return lista.every((s): s is string => typeof s === 'string' && PERMISO.test(s)) ? lista : null;
}

async function huella(texto: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
