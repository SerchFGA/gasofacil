// T-015 (RF-011): `/api/alertas/`. Es pública y sin cuentas: nada caro ni hacia afuera antes de
// validar, y nada de la suscripción en el registro ni en la respuesta.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import parametros from '../../config/parametros.json';
import { atender } from '../../src/lib/push/alertas';
import { deBase64url } from '../../src/lib/push/base64url';
import {
  AHORA,
  baseAlertas,
  CARGA,
  d1,
  direccion,
  filas,
  HOY,
  LLAVES,
  parDePrueba,
  suscribir,
} from './apoyo/base-alertas';

type Base = ReturnType<typeof baseAlertas>;
let db: Base;
let llaves: { privada: string; publica: string };
let pedidas: { url: string; init: RequestInit }[];
let codigo: number | Error;

const URL_API = 'https://gasofacil.mx/api/alertas/';
const cuerpo = (cambios: object = {}) => ({
  endpoint: direccion(1),
  keys: LLAVES,
  producto: 'regular',
  seguidas: ['pl-1-exp-es-2015', 'pl-2-exp-es-2015'],
  ...cambios,
});
function mandar(
  datos: unknown,
  o: {
    metodo?: string;
    cabeceras?: Record<string, string>;
    activas?: boolean;
    privada?: string;
  } = {},
) {
  const pedido = new Request(URL_API, {
    method: o.metodo ?? 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: 'https://gasofacil.mx', ...o.cabeceras },
    body: typeof datos === 'string' ? datos : JSON.stringify(datos),
  });
  return atender(pedido, {
    db: d1(db),
    privada: 'privada' in o ? o.privada : llaves.privada,
    publica: llaves.publica,
    activas: o.activas ?? true,
    ahora: AHORA,
    pedir: (async (url: string, init: RequestInit) => {
      pedidas.push({ url, init });
      if (codigo instanceof Error) throw codigo;
      return new Response(null, { status: codigo });
    }) as never,
  });
}
const seguidas = () =>
  (db.prepare('SELECT place_id FROM seguidas_push').all() as { place_id: number }[]).map(
    (f) => f.place_id,
  );
/** Otra llave válida con la forma correcta, pero que no es la guardada. */
const OTRA = { ...LLAVES, auth: 'A'.repeat(21) + 'Q' };

beforeAll(async () => {
  llaves = await parDePrueba();
});
beforeEach(() => {
  db = baseAlertas();
  pedidas = [];
  codigo = 201;
});

describe('alta', () => {
  it('manda un aviso de prueba y, si llega, guarda solo lo necesario', async () => {
    const r = await mandar(cuerpo());
    expect(r.status).toBe(201);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    expect(await r.text()).toBe('');
    expect(filas(db)).toMatchObject([
      { producto: 'regular', avisada: HOY, carga: CARGA, intentos: 0 },
    ]);
    expect(seguidas()).toEqual([1, 2]);
    const { url, init } = pedidas[0]!;
    expect(url).toBe(direccion(1));
    expect(init.redirect).toBe('manual');
    const h = new Headers(init.headers);
    expect(h.get('Content-Encoding')).toBe('aes128gcm');
    expect(h.get('TTL')).toMatch(/^\d+$/);
    expect(h.get('Authorization')).toMatch(/^vapid t=/);
  });

  it.each([404, 410, 403, 500, 302])('si el servicio responde %i, no guarda nada', async (c) => {
    codigo = c;
    expect((await mandar(cuerpo())).status).toBe(502);
    expect(filas(db)).toEqual([]);
  });

  it('ignora una gasolinera que ya no existe, pero no si no queda ninguna', async () => {
    expect(
      (await mandar(cuerpo({ seguidas: ['pl-1-exp-es-2015', 'pl-99-exp-es-2015'] }))).status,
    ).toBe(201);
    expect(seguidas()).toEqual([1]);
    const r = await mandar(cuerpo({ endpoint: direccion(2), seguidas: ['pl-99-exp-es-2015'] }));
    expect(r.status).toBe(400);
    expect(pedidas).toHaveLength(1);
  });
});

describe('cambio y baja', () => {
  beforeEach(async () => {
    await mandar(cuerpo());
    pedidas = [];
  });
  it('cambia combustible y lista sin otro aviso de prueba', async () => {
    const r = await mandar(cuerpo({ producto: 'diesel', seguidas: ['pl-3-exp-es-2015'] }));
    expect(r.status).toBe(204);
    expect(filas(db)).toMatchObject([{ producto: 'diesel' }]);
    expect(seguidas()).toEqual([3]);
    expect(pedidas).toEqual([]);
  });
  it('con las alertas apagadas se puede quitar una gasolinera, pero no dar de alta', async () => {
    const o = { activas: false };
    expect((await mandar(cuerpo({ seguidas: ['pl-1-exp-es-2015'] }), o)).status).toBe(204);
    expect(seguidas()).toEqual([1]);
    expect((await mandar(cuerpo({ endpoint: direccion(2) }), o)).status).toBe(503);
    expect(filas(db)).toHaveLength(1);
    expect(pedidas).toEqual([]);
  });
  it('sin la credencial de esa suscripción no cambia ni borra nada', async () => {
    expect(deBase64url(OTRA.auth)).toHaveLength(16);
    expect((await mandar(cuerpo({ keys: OTRA, seguidas: ['pl-3-exp-es-2015'] }))).status).toBe(403);
    // La baja no dice si existía.
    expect((await mandar(cuerpo({ keys: OTRA }), { metodo: 'DELETE' })).status).toBe(204);
    expect(seguidas()).toEqual([1, 2]);
  });
  it('la baja borra todo, se puede repetir y funciona aunque las alertas estén apagadas', async () => {
    const baja = { endpoint: direccion(1), keys: LLAVES };
    const o = { metodo: 'DELETE', activas: false, privada: undefined };
    expect((await mandar(baja, o)).status).toBe(204);
    expect(filas(db)).toEqual([]);
    expect(seguidas()).toEqual([]);
    expect((await mandar(baja, o)).status).toBe(204);
  });
});

describe('lo que se rechaza antes de tocar la base o la red', () => {
  const muchas = Array.from(
    { length: parametros.ALERTAS_MAX_SEGUIDAS + 1 },
    (_, i) => `pl-${i + 1}-exp-es-2015`,
  );
  it.each([
    ['no es JSON', 'https://fcm.googleapis.com/secreto', 400],
    ['null', 'null', 400],
    ['otro servidor', cuerpo({ endpoint: 'https://malo.mx/x' }), 400],
    ['llaves malas', cuerpo({ keys: { p256dh: 'x', auth: 'y' } }), 400],
    ['sin llaves', cuerpo({ keys: undefined }), 400],
    ['combustible', cuerpo({ producto: 'agua' }), 400],
    ['lista vacía', cuerpo({ seguidas: [] }), 400],
    ['lista que no es lista', cuerpo({ seguidas: 'pl-1' }), 400],
    ['permiso raro', cuerpo({ seguidas: ["'; DROP TABLE x"] }), 400],
    ['demasiadas', cuerpo({ seguidas: muchas }), 400],
    ['muy grande', cuerpo({ relleno: 'x'.repeat(parametros.ALERTAS_CUERPO_MAX_BYTES) }), 413],
  ])('%s', async (_, datos, esperado) => {
    expect((await mandar(datos)).status).toBe(esperado);
    expect(pedidas).toEqual([]);
    expect(db.prepare('SELECT * FROM altas_push').all()).toEqual([]);
  });
  it('otro sitio, sin origen, otro tipo u otro método', async () => {
    const h = (cabeceras: Record<string, string>) => mandar(cuerpo(), { cabeceras });
    expect((await h({ Origin: 'https://malo.mx' })).status).toBe(403);
    expect((await h({ Origin: 'null' })).status).toBe(403);
    expect((await h({ 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await mandar(cuerpo(), { metodo: 'POST' })).status).toBe(405);
    expect(pedidas).toEqual([]);
  });
  it('apagada o sin llave: 503', async () => {
    expect((await mandar(cuerpo(), { activas: false })).status).toBe(503);
    expect((await mandar(cuerpo(), { privada: undefined })).status).toBe(503);
    expect(pedidas).toEqual([]);
  });
});

describe('topes', () => {
  it('pasadas las altas del día no sale a la red; al otro día vuelve a contar', async () => {
    db.prepare('INSERT INTO altas_push VALUES (?, ?)').run(
      '2026-12-31',
      parametros.ALERTAS_ALTAS_DIA,
    );
    expect((await mandar(cuerpo())).status).toBe(503);
    expect(pedidas).toEqual([]);
    db.exec("UPDATE altas_push SET dia = '2026-12-30'");
    expect((await mandar(cuerpo())).status).toBe(201);
    expect(db.prepare('SELECT * FROM altas_push').all()).toEqual([{ dia: '2026-12-31', altas: 1 }]);
  });
  it('un alta que falla también cuenta', async () => {
    codigo = 404;
    await mandar(cuerpo());
    expect(db.prepare('SELECT altas FROM altas_push').get()).toEqual({ altas: 1 });
  });
  it('lleno el total, 503', async () => {
    db.exec('BEGIN');
    for (let i = 1; i <= parametros.ALERTAS_MAX_SUSCRIPCIONES; i++) suscribir(db, i + 10, []);
    db.exec('COMMIT');
    expect((await mandar(cuerpo())).status).toBe(503);
    expect(pedidas).toEqual([]);
  });
});

it('una falla de la base o de la red no se escribe en el registro ni en la respuesta', async () => {
  const espias = (['log', 'error', 'warn', 'info'] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  codigo = new TypeError(`fetch failed ${direccion(1)}`);
  const red = await mandar(cuerpo());
  db.exec('DROP TABLE seguidas_push; DROP TABLE suscripciones_push');
  const base = await mandar(cuerpo());
  expect([red.status, base.status]).toEqual([502, 503]);
  expect((await red.text()) + (await base.text())).toBe('');
  for (const e of espias) {
    expect(e).not.toHaveBeenCalled();
    e.mockRestore();
  }
});
