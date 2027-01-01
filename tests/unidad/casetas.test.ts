// T-019 (RF-019): `/api/casetas/`. Es pública: nada sale a la red sin un par válido y con cupo, y el
// token no aparece en la respuesta, en el registro ni en una redirección.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import parametros from '../../config/parametros.json';
import { consultar, leerPar } from '../../src/lib/casetas/casetas';
import { CIUDADES } from '../../src/lib/casetas/ciudades';
import { d1Binding } from './apoyo/d1-binding';
import { baseHasta } from './apoyo/migraciones';

const TOKEN = 'token-inventado-para-la-prueba';
const AHORA = new Date('2027-01-02T18:00:00Z');
const PAR = 'puebla_ciudad-de-mexico';
const RUTA = {
  advertencia: null,
  costo_caseta: 220.5,
  geojson: '{}',
  long_km: '131.46',
  peaje: 't',
  tiempo_min: 95,
};
const bien = (data: unknown) => Response.json({ data, response: { success: true, message: 'OK' } });
const punto = (lon: number, lat: number) =>
  JSON.stringify({ type: 'Point', coordinates: [lon, lat] });
/** Un camino justo en el punto pedido, o corrido unos grados. */
const linea = (init: RequestInit, corrido = 0) => {
  const d = init.body as URLSearchParams;
  const geojson = punto(Number(d.get('x')), Number(d.get('y')) + corrido);
  return bien({ id_routing_net: '6960', source: '8506', target: 5039, nombre: 'Calle', geojson });
};

let db: ReturnType<typeof baseHasta>;
let pedidas: { url: string; init: RequestInit }[];
let ruta: () => Response | Promise<Response>;
let registro: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  db = baseHasta('0008_casetas.sql');
  pedidas = [];
  ruta = () => bien(RUTA);
  registro = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  expect(JSON.stringify(registro.mock.calls)).not.toMatch(/token-inventado|puebla|mexico/i);
  registro.mockRestore();
});

function pedir(
  par = PAR,
  o: {
    token?: string;
    ahora?: Date;
    sitio?: string | null;
    buscar?: (init: RequestInit) => Response;
    destinos?: (init: RequestInit) => Response;
  } = {},
) {
  return consultar(par, 'sitio' in o ? o.sitio! : 'same-origin', {
    db: d1Binding(db) as never,
    token: 'token' in o ? o.token : TOKEN,
    ahora: o.ahora ?? AHORA,
    pedir: (async (url: string, init: RequestInit) => {
      pedidas.push({ url, init });
      if (url.endsWith('/buscadestino')) return (o.destinos ?? (() => bien([])))(init);
      return url.endsWith('/buscalinea') ? (o.buscar ?? linea)(init) : ruta();
    }) as never,
  });
}
const mas = (dias: number, min = 0) => new Date(+AHORA + dias * 86_400_000 + min * 60_000);
const cupo = () =>
  (db.prepare('SELECT consultas AS n FROM consultas_casetas').get() as { n: number } | undefined)
    ?.n ?? 0;

it('las ciudades: llaves únicas, dentro de México y sin repetir nombre en un estado', () => {
  expect(CIUDADES).toHaveLength(118);
  expect(new Set(CIUDADES.map((c) => c.ent + c.nombre)).size).toBe(CIUDADES.length);
  expect(new Set(CIUDADES.map((c) => c.slug)).size).toBe(CIUDADES.length);
  for (const c of CIUDADES) {
    expect(c.slug).toMatch(/^[a-z]+(-[a-z]+)*$/);
    expect(c.ent).toMatch(/^(0[1-9]|[12]\d|3[0-2])$/);
    expect(c.lat > parametros.MEXICO_LAT_MIN && c.lat < parametros.MEXICO_LAT_MAX).toBe(true);
    expect(c.lon > parametros.MEXICO_LON_MIN && c.lon < parametros.MEXICO_LON_MAX).toBe(true);
  }
});

it('solo pares de ciudades distintas que se unen por tierra', () => {
  expect(leerPar(PAR)).not.toBeNull();
  expect(leerPar('la-paz_tijuana')).not.toBeNull();
  expect(leerPar('la-paz_loreto')).not.toBeNull();
  for (const p of ['', 'puebla', 'puebla_puebla', 'puebla_atlantis', 'puebla_toluca_leon'])
    expect(leerPar(p), p).toBeNull();
  // Se cruza en transbordador: los kilómetros y el costo serían falsos.
  expect(leerPar('la-paz_mazatlan')).toBeNull();
  expect(leerPar('los-mochis_la-paz')).toBeNull();
});

it('un par inválido es 404 sin tocar la red ni el cupo', async () => {
  expect((await pedir('puebla_puebla')).status).toBe(404);
  expect(pedidas).toEqual([]);
  expect(cupo()).toBe(0);
});

it('sin token es 503 antes de todo', async () => {
  expect((await pedir(PAR, { token: undefined })).status).toBe(503);
  expect(pedidas).toEqual([]);
  expect(cupo()).toBe(0);
});

it('pide las dos líneas y la ruta de cuota en auto, y responde en centavos', async () => {
  const r = await pedir();
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({
    km: 131.5,
    centavos: 22050,
    aviso: null,
    consultada: AHORA.toISOString(),
  });
  expect(r.headers.get('Cache-Control')).toBe('no-store');
  expect(r.headers.get('X-Robots-Tag')).toBe('noindex');
  expect(pedidas.map((p) => p.url.split('/').pop())).toEqual(['buscalinea', 'buscalinea', 'cuota']);
  for (const { url, init } of pedidas) {
    expect(url).toMatch(/^https:\/\/gaia\.inegi\.org\.mx\/sakbe_v3\.1\/\w+$/);
    expect(init.method).toBe('POST');
    // Una redirección reenviaría el cuerpo, que lleva el token.
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  }
  const cuerpo = Object.fromEntries(pedidas[2]!.init.body as URLSearchParams);
  expect(cuerpo).toMatchObject({
    v: '1',
    type: 'json',
    key: TOKEN,
    id_i: '6960',
    target_f: '5039',
  });
});

it('lo guardado se reutiliza y se renueva al vencer', async () => {
  await pedir();
  await pedir(PAR, { ahora: mas(parametros.CASETAS_DIAS, -1) });
  expect(pedidas).toHaveLength(3);
  ruta = () => bien({ ...RUTA, costo_caseta: 240 });
  const r = await pedir(PAR, { ahora: mas(parametros.CASETAS_DIAS, 1) });
  expect(((await r.json()) as { centavos: number }).centavos).toBe(24000);
  expect(pedidas).toHaveLength(6);
  // El regreso es otra ruta.
  await pedir('ciudad-de-mexico_puebla');
  expect(pedidas).toHaveLength(9);
});

it('si al renovar falla, da lo viejo con su fecha, pero no para siempre', async () => {
  await pedir();
  ruta = () => new Response('caído', { status: 502 });
  const r = await pedir(PAR, { ahora: mas(parametros.CASETAS_DIAS, 1) });
  expect(((await r.json()) as { consultada: string }).consultada).toBe(AHORA.toISOString());
  const despues = await pedir(PAR, { ahora: mas(parametros.CASETAS_VIEJA_DIAS, 1) });
  expect(despues.status).toBe(503);
});

it('una falla no se repite hasta que pasa la espera', async () => {
  ruta = () => new Response('caído', { status: 502 });
  expect((await pedir()).status).toBe(503);
  expect((await pedir(PAR, { ahora: mas(0, parametros.CASETAS_REINTENTO_MIN - 1) })).status).toBe(
    503,
  );
  expect(cupo()).toBe(1);
  ruta = () => bien(RUTA);
  expect((await pedir(PAR, { ahora: mas(0, parametros.CASETAS_REINTENTO_MIN + 1) })).status).toBe(
    200,
  );
});

it('el cupo del día frena la red, no lo guardado; otro sitio no gasta cupo', async () => {
  await pedir();
  db.exec(`UPDATE consultas_casetas SET consultas = ${parametros.CASETAS_CONSULTAS_DIA}`);
  expect((await pedir()).status).toBe(200);
  expect((await pedir('puebla_toluca')).status).toBe(503);
  expect(pedidas).toHaveLength(3);
  // Sin cupo no es culpa del par: mañana se puede pedir.
  ruta = () => bien({ ...RUTA, long_km: 190 });
  expect((await pedir('puebla_toluca', { ahora: mas(0, 6 * 60 + 1) })).status).toBe(200);
  const antes = pedidas.length;
  for (const sitio of ['cross-site', 'same-site', 'none'])
    expect((await pedir('puebla_leon', { sitio })).status, sitio).toBe(503);
  expect((await pedir(PAR, { sitio: 'cross-site' })).status).toBe(200);
  expect(pedidas).toHaveLength(antes);
  // Safari viejo no manda la cabecera: cuenta como propio.
  ruta = () => bien({ ...RUTA, long_km: 420 });
  expect((await pedir('puebla_leon', { sitio: null })).status).toBe(200);
});

const MALAS: [string, () => Response | Promise<Response>][] = [
  [
    'clave rechazada con código 200',
    () => Response.json({ response: { success: false, message: `Clave ${TOKEN}` } }),
  ],
  ['no es JSON', () => new Response('<html>')],
  ['JSON que no es objeto', () => Response.json(null)],
  ['redirección', () => new Response(null, { status: 307, headers: { Location: 'https://x.mx' } })],
  ['tiempo agotado', () => Promise.reject(new Error(`abortado ${TOKEN}`))],
  ['sin kilómetros', () => bien({ ...RUTA, long_km: null })],
  ['kilómetros vacíos', () => bien({ ...RUTA, long_km: '' })],
  ['más corta que la línea recta', () => bien({ ...RUTA, long_km: 50 })],
  ['rodeo absurdo', () => bien({ ...RUTA, long_km: 900 })],
  ['costo negativo', () => bien({ ...RUTA, costo_caseta: -1 })],
  ['costo absurdo', () => bien({ ...RUTA, costo_caseta: parametros.VIAJE_CASETAS_MAX + 1 })],
  ['pasa por casetas y cuesta cero', () => bien({ ...RUTA, costo_caseta: 0 })],
  ['no pasa por casetas y cuesta', () => bien({ ...RUTA, peaje: 'f' })],
];
it.each(MALAS)('no se inventa una cifra: %s', async (_caso, respuesta) => {
  ruta = respuesta;
  const r = await pedir();
  expect(r.status).toBe(503);
  expect(await r.text()).toBe('');
  expect(registro).toHaveBeenCalledOnce();
  expect(db.prepare('SELECT consultada, metros FROM rutas_casetas').get()).toEqual({
    consultada: null,
    metros: null,
  });
});

it('el registro dice por qué rechazó el INEGI, sin el token', async () => {
  const rechazo = (message: string) => () =>
    Response.json({ response: { success: false, message } });
  await pedir(PAR, { buscar: rechazo('Clave NO autorizada. Vaya a https://x.mx') });
  expect(registro).toHaveBeenLastCalledWith(
    'casetas',
    'buscalinea: clave no autorizada, no mide 36 caracteres',
  );
  await pedir('puebla_toluca', { token: 'a'.repeat(36), buscar: rechazo('Clave NO autorizada.') });
  expect(registro).toHaveBeenLastCalledWith(
    'casetas',
    'buscalinea: clave no autorizada, mide 36 caracteres',
  );
  await pedir('puebla_leon', { buscar: rechazo(`Sin línea para ${TOKEN} ${'x'.repeat(200)}`) });
  const motivo = String(registro.mock.lastCall![1]);
  expect(motivo).toMatch(/^buscalinea: rechazada, Sin línea para \*\*\* x+$/);
  expect(motivo.length).toBeLessThan(120);
});

const SIN_LINEA = () =>
  Response.json({
    response: {
      success: false,
      message: 'No se encontró línea de red en las coordenadas enviadas, intenta con otra escala',
    },
  });
it('sin camino cerca prueba con escalas más amplias, y se queda con la primera que sirve', async () => {
  const escala = (p: { init: RequestInit }) => (p.init.body as URLSearchParams).get('escala');
  const primera = String(parametros.CASETAS_ESCALAS[0]);
  const r = await pedir(PAR, {
    buscar: (init) => (escala({ init }) === primera ? SIN_LINEA() : linea(init)),
  });
  expect(r.status).toBe(200);
  expect(pedidas.map(escala).sort()).toEqual(
    [...parametros.CASETAS_ESCALAS.slice(0, 2).flatMap((n) => [String(n), String(n)]), null].sort(),
  );
  // Una ruta gasta un solo cupo, pruebe las escalas que pruebe.
  expect(cupo()).toBe(1);
});

it('si ninguna escala sirve, o el rechazo es otro, no insiste', async () => {
  expect((await pedir(PAR, { buscar: SIN_LINEA })).status).toBe(503);
  expect(pedidas.length).toBeLessThanOrEqual(2 * parametros.CASETAS_ESCALAS.length);
  expect(registro).toHaveBeenLastCalledWith('casetas', 'buscalinea: sin camino cerca');
  pedidas = [];
  await pedir('puebla_toluca', {
    buscar: () => Response.json({ response: { success: false, message: 'Otra cosa' } }),
  });
  expect(pedidas).toHaveLength(2);
});

it('quita los espacios que se cuelan al pegar el token', async () => {
  await pedir(PAR, { token: ` ${TOKEN}\n` });
  expect((pedidas[0]!.init.body as URLSearchParams).get('key')).toBe(TOKEN);
  expect((await pedir('puebla_toluca', { token: ' ' })).status).toBe(503);
});

const metodos = () => pedidas.map((p) => p.url.split('/').pop());
it('si con caminos contesta vacío, pide la ruta entre los destinos registrados más cercanos', async () => {
  ruta = () => (metodos().includes('buscadestino') ? bien(RUTA) : new Response(''));
  const destinos = (init: RequestInit) => {
    const c = CIUDADES.find((x) => x.nombre === (init.body as URLSearchParams).get('buscar'))!;
    return bien([
      { id_dest: 1, nombre: 'Lejos', geojson: punto(c.lon, c.lat + 1) },
      { id_dest: 2, nombre: 'Sin punto', geojson: null },
      { id_dest: '77', nombre: 'Cerca', geojson: punto(c.lon, c.lat + 0.001) },
      { id_dest: 3, nombre: 'Menos cerca', geojson: punto(c.lon, c.lat + 0.01) },
    ]);
  };
  expect((await pedir(PAR, { destinos })).status).toBe(200);
  const cuerpo = Object.fromEntries(pedidas.at(-1)!.init.body as URLSearchParams);
  expect(cuerpo).toMatchObject({ dest_i: '77', dest_f: '77', v: '1' });
  expect(cuerpo).not.toHaveProperty('id_i');
  expect(cupo()).toBe(1);
});

it('si la de cuota sigue vacía usa la sugerida, y lo avisa', async () => {
  ruta = () =>
    metodos().at(-1) === 'optima'
      ? bien({ ...RUTA, advertencia: 'Terracería.' })
      : new Response('');
  const r = (await (await pedir()).json()) as { aviso: string };
  expect(r.aviso).toBe('Es la ruta que sugiere el INEGI: no dio una de cuota. Terracería.');
  expect(metodos().filter((m) => m === 'cuota')).toHaveLength(1);
  expect(cupo()).toBe(1);
});

it('si todo contesta vacío, falla con un número fijo de intentos', async () => {
  ruta = () => new Response('');
  const destinos = (init: RequestInit) => {
    const c = CIUDADES.find((x) => x.nombre === (init.body as URLSearchParams).get('buscar'))!;
    return bien([{ id_dest: 5, geojson: punto(c.lon, c.lat) }]);
  };
  expect((await pedir(PAR, { destinos })).status).toBe(503);
  // Tres intentos y las cuatro variantes del diagnóstico.
  expect(metodos().filter((m) => !m!.startsWith('busca'))).toEqual([
    ...['cuota', 'cuota', 'optima'],
    ...['cuota', 'cuota', 'detalle_c', 'libre'],
  ]);
  expect(registro).toHaveBeenCalledWith('casetas', 'variante xml: 200, 0 letras, ');
  expect(registro).toHaveBeenLastCalledWith('casetas', 'cuota y optima: vacías');
});

it('el diagnóstico no cambia la respuesta ni deja salir el token', async () => {
  ruta = () =>
    ['detalle_c', 'libre'].includes(metodos().at(-1)!)
      ? new Response(`<a>${TOKEN}</a>`)
      : new Response('');
  expect((await pedir()).status).toBe(503);
  expect(registro).toHaveBeenCalledWith('casetas', 'variante libre: 200, 37 letras, <a>***</a>');
});

it('un camino lejos de la ciudad no sirve: la ruta empezaría en otro lado', async () => {
  // Una décima de grado de latitud son unos 11 km.
  expect((await pedir(PAR, { buscar: (init) => linea(init, 0.1) })).status).toBe(503);
  expect(registro).toHaveBeenLastCalledWith('casetas', 'buscalinea: camino lejos de la ciudad');
  const sinPunto = () => bien({ id_routing_net: 1, source: 2, target: 3 });
  expect((await pedir('puebla_toluca', { buscar: sinPunto })).status).toBe(503);
  expect(pedidas.every((p) => p.url.endsWith('/buscalinea'))).toBe(true);
});

it('si lo que llega no se entiende, el registro dice qué fue, sin el token', async () => {
  ruta = () => new Response(`{"data":{"costo_caseta":NaN,"k":"${TOKEN}"}}`);
  expect((await pedir()).status).toBe(503);
  expect(String(registro.mock.lastCall![1])).toMatch(/^cuota: no es JSON, \d+ letras, .*NaN/);
  ruta = () => Promise.reject(new Error(`abortado ${TOKEN}`));
  await pedir('puebla_toluca');
  expect(registro).toHaveBeenLastCalledWith('casetas', 'cuota: sin respuesta');
});

it('sin la línea de una ciudad no pide la ruta', async () => {
  expect((await pedir(PAR, { buscar: () => bien([]) })).status).toBe(503);
  expect(pedidas.every((p) => p.url.endsWith('/buscalinea'))).toBe(true);
});

it('una ruta sin casetas es un cero de verdad, y `data` puede venir en lista', async () => {
  ruta = () => bien([{ ...RUTA, costo_caseta: '0', peaje: 'f', advertencia: 'null' }]);
  const buscar = (init: RequestInit) => {
    const d = init.body as URLSearchParams;
    const geojson = punto(Number(d.get('x')), Number(d.get('y')));
    return bien([{ id_routing_net: 1, source: 2, target: 3, geojson }]);
  };
  const r = (await (await pedir(PAR, { buscar })).json()) as object;
  expect(r).toMatchObject({ centavos: 0, aviso: null });
});

it('guarda la advertencia del INEGI, recortada', async () => {
  ruta = () => bien({ ...RUTA, advertencia: ` Terracería. ${'x'.repeat(900)}` });
  const { aviso } = (await (await pedir()).json()) as { aviso: string };
  expect(aviso).toMatch(/^Terracería\./);
  expect(aviso.length).toBeLessThanOrEqual(300);
});

it('si la base falla responde 503, sin lanzar', async () => {
  db.exec('DROP TABLE rutas_casetas');
  expect((await pedir()).status).toBe(503);
  expect(pedidas).toEqual([]);
});

it('la 0008 solo agrega', () => {
  const sql = readFileSync('migrations/0008_casetas.sql', 'utf8').replace(/--.*$/gm, '');
  expect(sql).not.toMatch(/\b(DROP|ALTER|DELETE FROM|UPDATE)\b/i);
});
