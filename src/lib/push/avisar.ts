// Avisa a quien sigue una gasolinera que bajó de precio (T-015, RF-011). Lo llama el cron de
// src/worker.ts después de la purga. Datos personales: devuelve solo conteos, nunca lanza y no
// escribe en el registro.
//
// Se deduplica por carga (`ingestas.cargada_en`) y no por fecha: si la CNE corrige el archivo del
// día, se vuelve a revisar a quien no recibió aviso. Quien ya recibió uno de esa fecha no recibe otro.
import parametros from '../../../config/parametros.json';
import { avisosPrecio, hayDuda, type Producto } from '../banderas';
import { leerMedianas, type BaseDatos } from '../datos/consultas';
import { nombreMostrado } from '../datos/nombre';
import { fechaLarga, pesos, rotulo } from '../presentacion';
import { enviar, type Desenlace, type Destino, type Mensaje, type Pedir } from './enviar';
import { firmador } from './vapid';

const A_LA_VEZ = 6;
const GRUPO = 30;
/** Fallas de un mismo servicio en una corrida antes de dejarlo para la siguiente. */
const FALLAS_POR_SERVICIO = 5;
/** El cron corre cada 15 minutos: que una corrida lenta no alcance a la otra. */
const TIEMPO_MAXIMO_MS = 5 * 60_000;
const DIA_MS = 864e5;

export const CONSULTAS_AVISAR = {
  carga: `
SELECT fecha_cne, cargada_en FROM ingestas WHERE estado = 'cargada' ORDER BY fecha_cne DESC LIMIT 1`,
  version: 'SELECT clave, valor, actualizada FROM version_datos',
  pagina: `
SELECT id, endpoint, p256dh, auth, producto, avisada, carga, intentos
FROM suscripciones_push WHERE carga < ?1 AND (carga, id) > (?3, ?4) ORDER BY carga, id LIMIT ?2`,
  caducar: 'DELETE FROM suscripciones_push WHERE avisada < ?1 RETURNING id',

  // Cambios que cada quien no ha visto: posteriores a su último aviso y a la última fecha que ya se
  // le revisó completa. El anterior es el periodo que terminó justo ese día: si no, el producto
  // faltó unos días o el periodo quedó de una corrida cortada, y no hay contra qué comparar. Con
  // tope hacia atrás: al encenderlas tras una pausa no salen bajas de hace semanas.
  cambios: `
SELECT s.id, p.place_id, p.centavos, p.banderas, e.permiso, e.tipo_vial, e.calle, e.numero,
       e.banderas AS estacion_banderas, e.cve_ent || e.cve_mun AS cvegeo,
       (SELECT CASE WHEN pp.hasta = p.desde THEN pp.centavos END FROM periodos_precio pp
        WHERE pp.place_id = p.place_id AND pp.producto = p.producto AND pp.desde < p.desde
        ORDER BY pp.desde DESC LIMIT 1) AS antes
FROM json_each(?1) j
CROSS JOIN suscripciones_push s ON s.id = j.value
CROSS JOIN seguidas_push g ON g.suscripcion = s.id
CROSS JOIN precios_actuales p ON p.place_id = g.place_id AND p.producto = s.producto
CROSS JOIN estaciones_publicas e ON e.place_id = p.place_id
WHERE p.ausente_desde IS NULL AND e.baja IS NULL AND p.desde <= ?2 AND p.desde > s.avisada
  AND p.desde >= date(?2, ?3)
  AND p.desde > coalesce((SELECT MAX(i.fecha_cne) FROM ingestas i
                          WHERE i.estado = 'cargada' AND i.fecha_cne < ?2 AND i.cargada_en <= s.carga), ?2)`,

  revisadas: `
UPDATE suscripciones_push SET carga = ?2, intentos = 0
WHERE id IN (SELECT value FROM json_each(?1)) AND carga < ?2`,
  // Se aparta antes de enviar: si el Worker muere a la mitad se pierde un aviso, no se duplica.
  apartar: `
UPDATE suscripciones_push SET carga = ?2, avisada = ?3, intentos = 0
WHERE id IN (SELECT value FROM json_each(?1)) AND carga < ?2 RETURNING id`,
  devolver:
    'UPDATE suscripciones_push SET carga = ?2, avisada = ?3, intentos = ?4 WHERE id = ?1 AND carga = ?5',
  borrar: 'DELETE FROM suscripciones_push WHERE id IN (SELECT value FROM json_each(?1))',
} as const;

export interface Baja {
  nombre: string;
  centavos: number;
  antes: number;
}
interface Suscripcion extends Destino {
  id: string;
  producto: Producto;
  avisada: string;
  carga: string;
  intentos: number;
}
interface Cambio {
  id: string;
  place_id: number;
  centavos: number;
  banderas: string;
  permiso: string;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  estacion_banderas: string;
  cvegeo: string | null;
  antes: number | null;
}

export interface Entrada {
  db: BaseDatos;
  privada: string | undefined;
  publica: string;
  activas: boolean;
  ahora: Date;
  pedir: Pedir;
  reloj?: () => number;
}
export interface Resultado {
  estado: 'apagada' | 'fuera-de-horario' | 'sin-publicar' | 'dato-viejo' | 'listo' | 'error';
  revisadas: number;
  enviados: number;
  borradas: number;
  fallas: number;
}

const CON_ARTICULO: Record<Producto, string> = {
  regular: 'la regular',
  premium: 'la premium',
  diesel: 'el diésel',
};

export function textoAviso(bajas: Baja[], producto: Producto, fecha: string): Mensaje {
  const [mayor, ...otras] = [...bajas].sort(
    (a, b) => b.antes - b.centavos - (a.antes - a.centavos),
  );
  const { nombre, centavos, antes } = mayor!;
  const mas = otras.length
    ? `, y ${otras.length === 1 ? 'bajó 1' : `bajaron ${otras.length}`} más`
    : '';
  return {
    titulo: `Bajó ${pesos(antes - centavos)} ${CON_ARTICULO[producto]}`,
    cuerpo: `${nombre}: ${pesos(centavos)}${mas}. Dato del ${fechaLarga(fecha)}. Fuente: CNE.`,
  };
}

/** Día y hora de la Ciudad de México. */
function enMexico(ahora: Date): { dia: string; hora: number } {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Mexico_City',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(ahora)
      .map((p) => [p.type, p.value]),
  );
  return { dia: `${partes.year}-${partes.month}-${partes.day}`, hora: Number(partes.hour) };
}

export async function avisar(e: Entrada): Promise<Resultado> {
  const r: Resultado = { estado: 'listo', revisadas: 0, enviados: 0, borradas: 0, fallas: 0 };
  try {
    const { dia, hora } = enMexico(e.ahora);
    // Antes que nada: el plazo se cumple también con las alertas apagadas.
    const limite = new Date(Date.parse(dia) - parametros.ALERTAS_CADUCIDAD_DIAS * DIA_MS);
    const { results } = await e.db
      .prepare(CONSULTAS_AVISAR.caducar)
      .bind(limite.toISOString().slice(0, 10))
      .all();
    r.borradas = results.length;
    if (!e.activas || !e.privada || !e.publica) return { ...r, estado: 'apagada' };
    if (hora < parametros.ALERTAS_HORA_INICIO || hora >= parametros.ALERTAS_HORA_FIN)
      return { ...r, estado: 'fuera-de-horario' };
    const ultima = await ultimaPublicada(e.db);
    if (!ultima) return { ...r, estado: 'sin-publicar' };
    if (Date.parse(dia) - Date.parse(ultima.fecha) > parametros.ALERTAS_DATO_MAX_DIAS * DIA_MS)
      return { ...r, estado: 'dato-viejo' };
    await revisar(e, e.privada, ultima, r);
    return r;
  } catch {
    // Sin la causa: puede traer una dirección. Lo ya enviado quedó apartado.
    return { ...r, estado: 'error' };
  }
}

interface Carga {
  fecha: string;
  carga: string;
}

/** La última carga, solo si las páginas ya la enseñan: el aviso no puede llegar antes que su precio. */
async function ultimaPublicada(db: BaseDatos): Promise<Carga | null> {
  const [ingesta, version] = await Promise.all([
    db.prepare(CONSULTAS_AVISAR.carga).first<{ fecha_cne: string; cargada_en: string | null }>(),
    db
      .prepare(CONSULTAS_AVISAR.version)
      .all<{ clave: string; valor: string; actualizada: string }>(),
  ]);
  const de = (clave: string) => version.results.find((v) => v.clave === clave);
  const publicada = de('publicada');
  if (!ingesta?.cargada_en || !publicada || publicada.valor !== de('purgada')?.valor) return null;
  if (Date.parse(ingesta.cargada_en) > Date.parse(publicada.actualizada)) return null;
  return { fecha: ingesta.fecha_cne, carga: ingesta.cargada_en };
}

async function revisar(e: Entrada, privada: string, { fecha, carga }: Carga, r: Resultado) {
  const reloj = e.reloj ?? Date.now;
  const inicio = reloj();
  const correr = (sql: string, ...valores: unknown[]) =>
    e.db
      .prepare(sql)
      .bind(...valores)
      .all<{ id: string }>();
  const borrar = async (ids: string[]) => {
    if (ids.length === 0) return;
    await correr(CONSULTAS_AVISAR.borrar, JSON.stringify(ids));
    r.borradas += ids.length;
  };

  const fallas = new Map<string, number>();
  const servicio = (s: Suscripcion) => s.endpoint.split('/')[2] ?? '';
  const cortado = (s: Suscripcion) => (fallas.get(servicio(s)) ?? 0) >= FALLAS_POR_SERVICIO;

  const firmar = await firmador(privada, e.publica, e.ahora);
  const basta = () =>
    reloj() - inicio > TIEMPO_MAXIMO_MS || r.enviados + r.fallas >= parametros.ALERTAS_POR_TICK;

  // Por páginas y con cursor: las que se quedan pendientes no tapan a las que van detrás.
  let ultima = { carga: '', id: '' };
  while (!basta()) {
    const { results: pagina } = await e.db
      .prepare(CONSULTAS_AVISAR.pagina)
      .bind(carga, parametros.ALERTAS_POR_TICK, ultima.carga, ultima.id)
      .all<Suscripcion>();
    if (pagina.length === 0) return;
    ultima = pagina.at(-1)!;
    r.revisadas += pagina.length;
    const bajas = await bajasDe(e.db, pagina, fecha);
    const sinAviso = pagina.filter((s) => !bajas.has(s.id)).map((s) => s.id);
    if (sinAviso.length) await correr(CONSULTAS_AVISAR.revisadas, JSON.stringify(sinAviso), carga);
    const pendientes = pagina.filter((s) => bajas.has(s.id));
    for (let i = 0; i < pendientes.length && !basta(); i += GRUPO)
      await mandarGrupo(pendientes.slice(i, i + GRUPO), bajas);
  }

  async function mandarGrupo(candidatas: Suscripcion[], bajas: Map<string, Baja[]>) {
    const grupo = candidatas.filter((s) => !cortado(s));
    if (grupo.length === 0) return;
    const { results } = await correr(
      CONSULTAS_AVISAR.apartar,
      JSON.stringify(grupo.map((s) => s.id)),
      carga,
      fecha,
    );
    const mias = new Set(results.map((f) => f.id));
    const cola = grupo.filter((s) => mias.has(s.id));
    const desenlaces = new Map<Suscripcion, Desenlace | 'sin-intentar'>();
    const siguientes = cola.values();
    await Promise.all(
      Array.from({ length: A_LA_VEZ }, async () => {
        for (const s of siguientes) {
          if (cortado(s)) {
            desenlaces.set(s, 'sin-intentar');
            continue;
          }
          const mensaje = textoAviso(bajas.get(s.id)!, s.producto, fecha);
          const d = await enviar(s, mensaje, firmar, e.pedir);
          desenlaces.set(s, d);
          const host = servicio(s);
          if (d === 'espera') fallas.set(host, FALLAS_POR_SERVICIO);
          else if (d === 'falla') fallas.set(host, (fallas.get(host) ?? 0) + 1);
        }
      }),
    );
    const con = (...d: string[]) => cola.filter((s) => d.includes(desenlaces.get(s)!));
    r.enviados += con('enviado').length;
    r.fallas += con('espera', 'falla').length;
    const devueltas = con('espera', 'falla', 'sin-intentar').map((s) => {
      const intentos = s.intentos + (desenlaces.get(s) === 'sin-intentar' ? 0 : 1);
      // Al tope se pierde este aviso, nunca la suscripción.
      const rendirse = intentos >= parametros.ALERTAS_MAX_INTENTOS;
      return e.db
        .prepare(CONSULTAS_AVISAR.devolver)
        .bind(s.id, rendirse ? carga : s.carga, s.avisada, rendirse ? 0 : intentos, carga);
    });
    // Primero las que hay que reintentar: si el borrado falla, no se pierden.
    if (devueltas.length) await e.db.batch(devueltas);
    await borrar(con('muerta').map((s) => s.id));
  }
}

/** Las bajas que se pueden avisar, por suscripción. Un precio en duda no se avisa (RN-02). */
async function bajasDe(db: BaseDatos, suscripciones: Suscripcion[], fecha: string) {
  const por = new Map<string, Baja[]>();
  const { results } = await db
    .prepare(CONSULTAS_AVISAR.cambios)
    .bind(
      JSON.stringify(suscripciones.map((s) => s.id)),
      fecha,
      `-${parametros.ALERTAS_DATO_MAX_DIAS} days`,
    )
    .all<Cambio>();
  const candidatos = results.filter(
    (c) => c.antes !== null && c.antes - c.centavos >= parametros.ALERTAS_BAJA_MIN_CENTAVOS,
  );
  const medianas = await leerMedianas(
    db,
    candidatos.flatMap((c) => c.cvegeo ?? []),
  );
  const productos = new Map(suscripciones.map((s) => [s.id, s.producto]));
  for (const c of candidatos) {
    const producto = productos.get(c.id)!;
    const mediana = c.cvegeo ? medianas[c.cvegeo]?.[producto] : undefined;
    if (hayDuda(avisosPrecio(producto, c, c.estacion_banderas, mediana))) continue;
    const nombre = rotulo(nombreMostrado({ ...c, tipoVial: c.tipo_vial }), true).titulo;
    por.set(c.id, [...(por.get(c.id) ?? []), { nombre, centavos: c.centavos, antes: c.antes! }]);
  }
  return por;
}
