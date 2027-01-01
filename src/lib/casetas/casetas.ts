// Kilómetros y casetas entre dos ciudades con la API de Ruteo SAKBÉ del INEGI (T-019, RF-019):
// `/api/casetas/`. Es pública, así que solo acepta pares de una lista, guarda lo que responde el INEGI y
// tiene un cupo diario. El token va en el cuerpo de la petición: nunca en la respuesta, en un registro ni
// en una redirección. Lo dudoso no se guarda ni se muestra (RN-02).
import parametros from '../../../config/parametros.json';
import { distanciaM } from '../cerca/zonas';
import type { BaseDatos } from '../datos/consultas';
import { CIUDADES, porTierra, type Ciudad } from './ciudades';

export interface Entorno {
  db: BaseDatos;
  token: string | undefined;
  ahora: Date;
  pedir: (url: string, init: RequestInit) => Promise<Response>;
}

export interface Ruta {
  km: number;
  centavos: number;
  aviso: string | null;
  /** Cuándo respondió el INEGI, en UTC. */
  consultada: string;
}

interface Fila {
  metros: number | null;
  centavos: number | null;
  aviso: string | null;
  consultada: string | null;
  fallo: string | null;
}
type Medida = { metros: number; centavos: number; aviso: string | null };

const API = 'https://gaia.inegi.org.mx/sakbe_v3.1/';
const MINUTO = 60_000;
const DIA = 1440 * MINUTO;
const AVISO_MAX = 300;
const SUGERIDA = 'Es la ruta que sugiere el INEGI: no dio una de cuota.';
const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const vacia = (status: number) => new Response(null, { status, headers });

/** Una falla con un motivo fijo: es lo único que va al registro. */
class Falla extends Error {}
class SinCamino extends Falla {}
class Vacia extends Falla {}
class SinDestino extends Falla {}

export function leerPar(par: string): [Ciudad, Ciudad] | null {
  const partes = par.split('_');
  if (partes.length !== 2) return null;
  const [a, b] = partes.map((s) => CIUDADES.find((c) => c.slug === s));
  return a && b && a !== b && porTierra(a.ent, b.ent) ? [a, b] : null;
}

/** `sitio` es la cabecera `Sec-Fetch-Site`: otro sitio web no gasta el cupo. Contra un programa está el tope. */
export async function consultar(par: string, sitio: string | null, e: Entorno): Promise<Response> {
  const ciudades = leerPar(par);
  if (!ciudades) return vacia(404);
  const token = e.token?.trim();
  if (!token) {
    console.log('casetas', 'sin token');
    return vacia(503);
  }
  try {
    const ruta = await resolver(ciudades, sitio === null || sitio === 'same-origin', e, token);
    return ruta ? Response.json(ruta, { headers }) : vacia(503);
  } catch {
    console.log('casetas', 'base');
    return vacia(503);
  }
}

async function resolver(
  [a, b]: [Ciudad, Ciudad],
  propio: boolean,
  e: Entorno,
  token: string,
): Promise<Ruta | null> {
  const fila = await e.db
    .prepare(
      `SELECT metros, centavos, aviso, consultada, fallo FROM rutas_casetas
       WHERE origen = ?1 AND destino = ?2`,
    )
    .bind(a.slug, b.slug)
    .first<Fila>();
  const edad = (fecha: string | null | undefined) =>
    fecha ? +e.ahora - Date.parse(fecha) : Infinity;
  const guardada = () =>
    fila && edad(fila.consultada) < parametros.CASETAS_VIEJA_DIAS * DIA
      ? respuesta(fila as Medida, fila.consultada!)
      : null;
  if (edad(fila?.consultada) < parametros.CASETAS_DIAS * DIA) return guardada();
  if (!propio || edad(fila?.fallo) < parametros.CASETAS_REINTENTO_MIN * MINUTO) return guardada();
  if (!(await apartar(e))) {
    console.log('casetas', 'cupo');
    return guardada();
  }

  const hora = e.ahora.toISOString();
  let medida: Medida;
  try {
    medida = await medir(a, b, e, token);
  } catch (error) {
    // Cualquier otro error puede traer la petición, con el token: no se registra.
    console.log('casetas', error instanceof Falla ? error.message : 'red');
    await e.db
      .prepare(
        `INSERT INTO rutas_casetas (origen, destino, fallo) VALUES (?1, ?2, ?3)
         ON CONFLICT (origen, destino) DO UPDATE SET fallo = excluded.fallo`,
      )
      .bind(a.slug, b.slug, hora)
      .all();
    return guardada();
  }
  await e.db
    .prepare(
      `INSERT INTO rutas_casetas (origen, destino, metros, centavos, aviso, consultada)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (origen, destino) DO UPDATE SET metros = excluded.metros,
         centavos = excluded.centavos, aviso = excluded.aviso, consultada = excluded.consultada,
         fallo = NULL`,
    )
    .bind(a.slug, b.slug, medida.metros, medida.centavos, medida.aviso, hora)
    .all();
  return respuesta(medida, hora);
}

const respuesta = (m: Medida, consultada: string): Ruta => ({
  km: Math.round(m.metros / 100) / 10,
  centavos: m.centavos,
  aviso: m.aviso,
  consultada,
});

/** Aparta una consulta del día, o dice que ya no hay. */
async function apartar(e: Entorno): Promise<boolean> {
  const dia = e.ahora.toISOString().slice(0, 10);
  await e.db.prepare('DELETE FROM consultas_casetas WHERE dia < ?1').bind(dia).all();
  const { results } = await e.db
    .prepare(
      `INSERT INTO consultas_casetas (dia, consultas) VALUES (?1, 1)
       ON CONFLICT (dia) DO UPDATE SET consultas = consultas + 1 WHERE consultas < ?2
       RETURNING consultas`,
    )
    .bind(dia, parametros.CASETAS_CONSULTAS_DIA)
    .all();
  return results.length > 0;
}

async function medir(a: Ciudad, b: Ciudad, e: Entorno, token: string): Promise<Medida> {
  const signal = AbortSignal.timeout(parametros.CASETAS_ESPERA_MS);
  const llamar = async (metodo: string, datos: Record<string, string>) => {
    const r = await alcanza(metodo, () =>
      e.pedir(API + metodo, {
        method: 'POST',
        body: new URLSearchParams({ ...datos, type: 'json', key: token }),
        // Seguir una redirección reenviaría el cuerpo, con el token.
        redirect: 'manual',
        signal,
      }),
    );
    if (r.status !== 200) throw new Falla(`${metodo}: estado ${r.status}`);
    const texto = await alcanza(metodo, () => r.text());
    // Así contesta cuando no logra unir los dos extremos.
    if (texto.trim() === '') throw new Vacia(`${metodo}: vacía`);
    const json = leer(texto, metodo, token) as {
      data?: unknown;
      response?: { success?: unknown; message?: unknown };
    } | null;
    // Una clave rechazada también llega con 200.
    if (json?.response?.success !== true) {
      const mensaje = json?.response?.message;
      const Tipo = /otra escala/i.test(String(mensaje)) ? SinCamino : Falla;
      throw new Tipo(`${metodo}: ${motivo(mensaje, token)}`);
    }
    return json.data;
  };
  const uno = async (metodo: string, datos: Record<string, string>) => {
    const data = await llamar(metodo, datos);
    const dato: unknown = Array.isArray(data) ? data[0] : data;
    if (typeof dato !== 'object' || dato === null) throw new Falla(`${metodo}: sin datos`);
    return dato as Record<string, unknown>;
  };
  /** El camino más cercano. Con una escala chica el INEGI busca muy cerca y puede no hallar nada. */
  const cercana = async (c: Ciudad) => {
    for (const escala of parametros.CASETAS_ESCALAS) {
      const datos = { x: String(c.lon), y: String(c.lat), proj: 'GRS80', escala: String(escala) };
      try {
        return await uno('buscalinea', datos);
      } catch (error) {
        if (!(error instanceof SinCamino)) throw error;
      }
    }
    throw new SinCamino('buscalinea: sin camino cerca');
  };
  const linea = async (c: Ciudad, lado: 'i' | 'f') => {
    const d = await cercana(c);
    if (kmDe(d.geojson, c) > parametros.CASETAS_CAMINO_MAX_KM)
      throw new Falla('buscalinea: camino lejos de la ciudad');
    return {
      [`id_${lado}`]: entero(d.id_routing_net, 'id_routing_net'),
      [`source_${lado}`]: entero(d.source, 'source'),
      [`target_${lado}`]: entero(d.target, 'target'),
    };
  };
  /** El destino registrado por el INEGI (localidad, terminal, museo) más cercano al centro. */
  const destino = async (c: Ciudad, lado: 'i' | 'f') => {
    const data = await llamar('buscadestino', { buscar: c.nombre, proj: 'GRS80', num: '50' });
    const cerca = (
      Array.isArray(data) ? (data as ({ id_dest?: unknown; geojson?: unknown } | null)[]) : []
    )
      .map((d) => ({ id: d?.id_dest, km: kmDe(d?.geojson, c) }))
      .filter((d) => d.km <= parametros.CASETAS_CAMINO_MAX_KM)
      .sort((x, y) => x.km - y.km)[0];
    if (!cerca) throw new SinDestino('buscadestino: sin destino cerca');
    return { [`dest_${lado}`]: entero(cerca.id, 'id_dest') };
  };
  const extremos = async (
    buscar: (c: Ciudad, lado: 'i' | 'f') => Promise<Record<string, string>>,
  ) => {
    const [inicio, fin] = await Promise.all([buscar(a, 'i'), buscar(b, 'f')]);
    return { ...inicio, ...fin, v: '1' };
  };
  // Contesta vacío cuando no logra unir los extremos: el camino junto al centro puede no conectar con
  // su red, y en zonas con pocas autopistas falla la de cuota. Solo entonces se prueba lo siguiente.
  const caminos = await extremos(linea);
  const destinos = () => extremos(destino);
  const intentos: [string, () => Promise<Record<string, string>>][] = [
    ['cuota', async () => caminos],
    ['cuota', destinos],
    ['optima', async () => caminos],
  ];
  let d: Record<string, unknown> | null = null;
  let ruta = '';
  for (const [metodo, datos] of intentos) {
    try {
      d = await uno(metodo, await datos());
      ruta = metodo;
      break;
    } catch (error) {
      if (!(error instanceof Vacia || error instanceof SinDestino)) throw error;
    }
  }
  if (!d) {
    // Diagnóstico temporal (2027-01-01): qué otra forma de pedirla sí contesta. Solo va al registro.
    const variantes: [string, string, Record<string, string>][] = [
      ['merc', 'cuota', { type: 'json', proj: 'MERC' }],
      ['xml', 'cuota', { type: 'xml' }],
      ['detalle', 'detalle_c', { type: 'json' }],
      ['libre', 'libre', { type: 'json' }],
    ];
    await Promise.all(
      variantes.map(async ([nombre, metodo, datos]) => {
        const body = new URLSearchParams({ ...caminos, ...datos, key: token });
        const init: RequestInit = { method: 'POST', body, redirect: 'manual', signal };
        const que = await e
          .pedir(API + metodo, init)
          .then(async (r) => {
            const texto = await r.text();
            const limpio = texto.replaceAll(token, '***').slice(0, 160);
            return `${r.status}, ${texto.length} letras, ${limpio}`;
          })
          .catch(() => 'sin respuesta');
        console.log('casetas', `variante ${nombre}: ${que}`);
      }),
    );
    throw new Falla('cuota y optima: vacías');
  }

  const km = numero(d.long_km, 'long_km');
  const recta = distanciaM(a.lat, a.lon, b.lat, b.lon) / 1000;
  const holgura = parametros.CASETAS_HOLGURA_KM;
  if (km <= 0 || km < recta - holgura || km > recta * parametros.CASETAS_RODEO_MAX + holgura)
    throw new Falla(`${ruta}: long_km fuera de rango`);
  const costo = numero(d.costo_caseta, 'costo_caseta');
  if (costo < 0 || costo > parametros.VIAJE_CASETAS_MAX)
    throw new Falla(`${ruta}: costo_caseta fuera de rango`);
  if (d.peaje !== (costo > 0 ? 't' : 'f')) throw new Falla(`${ruta}: peaje no coincide`);
  const advertencia = typeof d.advertencia === 'string' ? d.advertencia.trim() : '';
  const aviso = [ruta === 'optima' ? SUGERIDA : '', advertencia === 'null' ? '' : advertencia]
    .filter(Boolean)
    .join(' ');
  return {
    metros: Math.round(km * 1000),
    centavos: Math.round(costo * 100),
    aviso: aviso === '' ? null : aviso.slice(0, AVISO_MAX),
  };
}

/** Se acabó el tiempo o se cortó la red. El error original puede traer la petición: no se usa. */
async function alcanza<T>(metodo: string, hacer: () => Promise<T>): Promise<T> {
  try {
    return await hacer();
  } catch {
    throw new Falla(`${metodo}: sin respuesta`);
  }
}

/** El error de JSON cita el pedazo que no se entendió: sin el token, sirve para el registro. */
function leer(texto: string, metodo: string, token: string): unknown {
  try {
    return JSON.parse(texto.replaceAll(token, '***'));
  } catch (error) {
    const que = (error as Error).message.slice(0, 120);
    throw new Falla(`${metodo}: no es JSON, ${texto.length} letras, ${que}`);
  }
}

/** Qué tan lejos quedó del centro lo que halló el INEGI. Sin un punto que se entienda, infinito. */
function kmDe(geojson: unknown, c: Ciudad): number {
  let p: unknown = null;
  try {
    p = typeof geojson === 'string' ? JSON.parse(geojson) : geojson;
  } catch {
    return Infinity;
  }
  const punto = (p as { coordinates?: unknown } | null)?.coordinates;
  const [lon, lat]: unknown[] = Array.isArray(punto) ? punto : [];
  if (typeof lon !== 'number' || typeof lat !== 'number') return Infinity;
  const km = distanciaM(c.lat, c.lon, lat, lon) / 1000;
  return Number.isFinite(km) ? km : Infinity;
}

/** Por qué rechazó el INEGI, sin el token y recortado: va al registro. */
function motivo(mensaje: unknown, token: string): string {
  const texto = typeof mensaje === 'string' ? mensaje.replaceAll(token, '***') : 'sin mensaje';
  // La documentación dice que la clave mide 36: si no, se pegó mal.
  return /no autorizada/i.test(texto)
    ? `clave no autorizada, ${token.length === 36 ? 'mide' : 'no mide'} 36 caracteres`
    : `rechazada, ${texto.slice(0, 80)}`;
}

/** La API manda números unas veces como número y otras como texto. */
function numero(v: unknown, campo: string): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Falla(`${campo}: no es número`);
  return n;
}

function entero(v: unknown, campo: string): string {
  const n = numero(v, campo);
  if (!Number.isInteger(n)) throw new Falla(`${campo}: no es entero`);
  return String(n);
}
