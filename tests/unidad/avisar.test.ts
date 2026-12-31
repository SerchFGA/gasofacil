// T-015 (RF-011): a quién se avisa tras cada carga, y qué pasa cuando el servicio de avisos falla.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import parametros from '../../config/parametros.json';
import { avisar, CONSULTAS_AVISAR, textoAviso } from '../../src/lib/push/avisar';
import {
  AHORA,
  AYER,
  baseAlertas,
  cambiar,
  CARGA,
  CARGA_AYER,
  d1,
  direccion,
  filas,
  HOY,
  idDe,
  parDePrueba,
  suscribir,
} from './apoyo/base-alertas';

type Base = ReturnType<typeof baseAlertas>;
let db: Base;
let llaves: { privada: string; publica: string };
let pedidas: string[];
let responder: (url: string) => number | Error;

const pedir = async (url: string) => {
  pedidas.push(url);
  const r = responder(url);
  if (r instanceof Error) throw r;
  return new Response(null, { status: r });
};
const correr = (o: { ahora?: Date; base?: Base; activas?: boolean; privada?: string } = {}) =>
  avisar({
    db: d1(o.base ?? db),
    privada: 'privada' in o ? o.privada : llaves.privada,
    publica: llaves.publica,
    activas: o.activas ?? true,
    ahora: o.ahora ?? AHORA,
    pedir: pedir as never,
  });
const una = (n = 1) => filas(db).find((f) => f.id === idDe(n))!;

beforeAll(async () => {
  llaves = await parDePrueba();
});
beforeEach(() => {
  db = baseAlertas();
  pedidas = [];
  responder = () => 201;
});

describe('a quién se avisa', () => {
  it('avisa una vez cuando baja una de las suyas', async () => {
    suscribir(db, 1, [1, 2]);
    cambiar(db, 1, 2260);
    expect(await correr()).toMatchObject({ estado: 'listo', enviados: 1 });
    expect(pedidas).toEqual([direccion(1)]);
    expect(una()).toMatchObject({ avisada: HOY, carga: CARGA, intentos: 0 });
    await correr();
    expect(pedidas).toHaveLength(1);
  });

  it('no avisa si sube, si no cambia, si baja muy poco o si es otro combustible', async () => {
    suscribir(db, 1, [1]);
    suscribir(db, 2, [2]);
    suscribir(db, 3, [3]);
    suscribir(db, 4, [1], { producto: 'diesel' });
    cambiar(db, 1, 2350);
    cambiar(db, 3, 2320 - parametros.ALERTAS_BAJA_MIN_CENTAVOS + 1);
    expect(await correr()).toMatchObject({ enviados: 0 });
    expect(filas(db).map((f) => f.carga)).toEqual([CARGA, CARGA, CARGA, CARGA]);
    // La fecha del último aviso no se mueve si no hubo aviso.
    expect(una().avisada).toBe('2026-12-20');
  });

  it('no avisa de un precio en duda', async () => {
    suscribir(db, 1, [1]);
    suscribir(db, 2, [2]);
    suscribir(db, 3, [1], { producto: 'premium' });
    cambiar(db, 1, 2200, HOY, 'SALTO_BRUSCO');
    cambiar(db, 2, 1500); // Muy por debajo de la mediana, sin bandera guardada.
    cambiar(db, 1, 2000, HOY, '', 'premium');
    db.exec("UPDATE estaciones SET banderas = 'PREMIUM_MENOR_REGULAR' WHERE place_id = 1");
    expect(await correr()).toMatchObject({ enviados: 0 });
  });

  it('no avisa de una gasolinera de baja ni de un producto que ya no viene', async () => {
    suscribir(db, 1, [1, 2]);
    cambiar(db, 1, 2200);
    cambiar(db, 2, 2200);
    db.exec(`UPDATE estaciones SET baja = '${HOY}' WHERE place_id = 1;
      UPDATE precios_actuales SET ausente_desde = '${HOY}' WHERE place_id = 2`);
    expect(await correr()).toMatchObject({ enviados: 0 });
  });

  it('un producto que regresa tras faltar no se compara con el de antes', async () => {
    suscribir(db, 1, [1]);
    cambiar(db, 1, 2200);
    db.exec("UPDATE periodos_precio SET hasta = '2026-12-20'");
    expect(await correr()).toMatchObject({ enviados: 0 });
  });

  it('no avisa de cambios anteriores a lo que ya se revisó', async () => {
    suscribir(db, 1, [1]);
    cambiar(db, 1, 2200, AYER);
    expect(await correr()).toMatchObject({ enviados: 0 });
  });

  it('si se saltó un día, avisa del cambio de ese día', async () => {
    suscribir(db, 1, [1], { carga: '2026-12-29T00:25:00.000Z' });
    db.exec(`INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada, cargada_en)
      VALUES ('2026-12-28', 'a', 'b', 'cargada', 3, 5, 0, 0, 'x', '2026-12-29T00:25:00.000Z')`);
    cambiar(db, 1, 2200, AYER);
    expect(await correr()).toMatchObject({ enviados: 1 });
  });
});

it('al encenderlas tras varios días no avisa de bajas viejas', async () => {
  suscribir(db, 1, [1], { avisada: '2026-12-01', carga: '2026-12-02T00:25:00.000Z' });
  db.exec(`INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada, cargada_en)
    VALUES ('2026-12-01', 'a', 'b', 'cargada', 3, 5, 0, 0, 'x', '2026-12-02T00:25:00.000Z')`);
  cambiar(db, 1, 2200, '2026-12-20');
  expect(await correr()).toMatchObject({ enviados: 0 });
  expect(una().carga).toBe(CARGA);
});

describe('una corrección del mismo día', () => {
  const corregir = () =>
    db.exec(`UPDATE ingestas SET cargada_en = '2026-12-31T01:25:00.000Z' WHERE fecha_cne = '${HOY}';
      UPDATE version_datos SET valor = 'v3', actualizada = '2026-12-31T01:30:00.000Z'`);
  const luego = new Date('2026-12-31T01:45:00Z');

  it('avisa de la baja que trae a quien no había recibido aviso', async () => {
    suscribir(db, 1, [1]);
    expect(await correr()).toMatchObject({ enviados: 0 });
    cambiar(db, 1, 2200);
    corregir();
    expect(await correr({ ahora: luego })).toMatchObject({ enviados: 1 });
  });

  it('no repite a quien ya recibió uno de esa fecha', async () => {
    suscribir(db, 1, [1, 2]);
    cambiar(db, 1, 2200);
    await correr();
    cambiar(db, 2, 2200);
    corregir();
    expect(await correr({ ahora: luego })).toMatchObject({ enviados: 0 });
  });
});

describe('cuándo se avisa', () => {
  beforeEach(() => {
    suscribir(db, 1, [1]);
    cambiar(db, 1, 2200);
  });
  it('solo de día en la Ciudad de México; de noche espera a la mañana', async () => {
    for (const h of ['2026-12-31T04:00:00Z', '2026-12-31T12:59:00Z'])
      expect(await correr({ ahora: new Date(h) })).toMatchObject({ estado: 'fuera-de-horario' });
    expect(await correr({ ahora: new Date('2026-12-31T13:00:00Z') })).toMatchObject({
      enviados: 1,
    });
  });
  it('espera a que la página ya enseñe el precio nuevo', async () => {
    db.exec("UPDATE version_datos SET valor = 'v3' WHERE clave = 'publicada'");
    expect(await correr()).toMatchObject({ estado: 'sin-publicar' });
    // Cargada y sin publicar todavía: las dos versiones son iguales, pero de la carga anterior.
    db.exec("UPDATE version_datos SET valor = 'v1', actualizada = '2026-12-30T00:30:00.000Z'");
    expect(await correr()).toMatchObject({ estado: 'sin-publicar' });
    expect(pedidas).toEqual([]);
  });
  it('un dato viejo no se avisa', async () => {
    expect(await correr({ ahora: new Date('2027-01-10T00:45:00Z') })).toMatchObject({
      estado: 'dato-viejo',
    });
  });
  it('apagada, sin llave o sin las tablas no hace nada ni lanza', async () => {
    expect(await correr({ activas: false })).toMatchObject({ estado: 'apagada' });
    expect(await correr({ privada: undefined })).toMatchObject({ estado: 'apagada' });
    db.exec('DROP TABLE seguidas_push; DROP TABLE suscripciones_push');
    expect(await correr()).toMatchObject({ estado: 'error' });
    expect(pedidas).toEqual([]);
  });
});

describe('cuando el servicio de avisos no lo acepta', () => {
  beforeEach(() => cambiar(db, 1, 2200));

  it.each([404, 410])('con %i borra la suscripción y lo que seguía', async (codigo) => {
    suscribir(db, 1, [1, 2]);
    responder = () => codigo;
    expect(await correr()).toMatchObject({ enviados: 0, borradas: 1 });
    expect(filas(db)).toEqual([]);
    expect(db.prepare('SELECT * FROM seguidas_push').all()).toEqual([]);
  });

  it.each([429, 500, 403, 302])(
    'con %i reintenta, y al tope pierde el aviso, no a la persona',
    async (codigo) => {
      suscribir(db, 1, [1]);
      responder = () => codigo;
      for (let i = 1; i < parametros.ALERTAS_MAX_INTENTOS; i++) {
        await correr();
        expect(una()).toMatchObject({ avisada: '2026-12-20', carga: CARGA_AYER, intentos: i });
      }
      await correr();
      expect(una()).toMatchObject({ carga: CARGA, intentos: 0 });
      await correr();
      expect(pedidas).toHaveLength(parametros.ALERTAS_MAX_INTENTOS);
    },
  );

  it('si la red falla, reintenta; al salir bien, la cuenta vuelve a cero', async () => {
    suscribir(db, 1, [1]);
    responder = () => new TypeError(`fetch failed ${direccion(1)}`);
    await correr();
    expect(una().intentos).toBe(1);
    responder = () => 201;
    expect(await correr()).toMatchObject({ enviados: 1 });
    expect(una()).toMatchObject({ avisada: HOY, intentos: 0 });
  });

  it('un servicio caído no frena a los demás, y a las que no se intentaron no les cuenta', async () => {
    const total = 80;
    for (let i = 1; i <= total; i++) suscribir(db, i, [1]);
    suscribir(db, 100, [1], { host: 'updates.push.services.mozilla.com' });
    responder = (u) => (u.includes('googleapis') ? 503 : 201);
    expect(await correr()).toMatchObject({ enviados: 1 });
    const intentadas = pedidas.filter((u) => u.includes('googleapis')).length;
    expect(intentadas).toBeLessThan(total);
    expect(filas(db).filter((f) => f.intentos > 0)).toHaveLength(intentadas);
    expect(filas(db).filter((f) => f.carga === CARGA_AYER)).toHaveLength(total);
  });

  it('un servicio caído con más de una página pendiente no tapa a quien va detrás', async () => {
    const total = parametros.ALERTAS_POR_TICK + 20;
    db.exec('BEGIN');
    for (let i = 1; i <= total; i++) suscribir(db, i, [1]);
    suscribir(db, total + 1, [1], { host: 'updates.push.services.mozilla.com' });
    db.exec('COMMIT');
    responder = (u) => (u.includes('googleapis') ? 429 : 201);
    expect(await correr()).toMatchObject({ enviados: 1 });
  });

  it('no manda más de ALERTAS_POR_TICK en una corrida; las demás van en la siguiente', async () => {
    const total = parametros.ALERTAS_POR_TICK + 20;
    db.exec('BEGIN');
    for (let i = 1; i <= total; i++) suscribir(db, i, [1]);
    db.exec('COMMIT');
    const { enviados } = await correr();
    expect(enviados).toBeLessThanOrEqual(parametros.ALERTAS_POR_TICK);
    await correr();
    expect(new Set(pedidas).size).toBe(total);
    expect(pedidas).toHaveLength(total);
  });

  it('una dirección guardada que no es de un servicio conocido no se pide', async () => {
    suscribir(db, 1, [1], { host: 'malo.mx' });
    await correr();
    expect(pedidas).toEqual([]);
    expect(filas(db)).toEqual([]);
  });

  it('si falla el borrado de una muerta, la que hay que reintentar no pierde su aviso', async () => {
    suscribir(db, 1, [1]);
    suscribir(db, 2, [1]);
    db.exec(`CREATE TRIGGER sin_borrar BEFORE DELETE ON suscripciones_push
      BEGIN SELECT RAISE(ABORT, 'caida'); END`);
    responder = (url) => (url === direccion(1) ? 410 : 500);
    await correr().catch(() => undefined);
    expect(una(2)).toMatchObject({ carga: CARGA_AYER, avisada: '2026-12-20', intentos: 1 });
  });

  it('nunca escribe en el registro ni devuelve la dirección', async () => {
    const espias = (['log', 'error', 'warn', 'info'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    suscribir(db, 1, [1]);
    responder = () => new TypeError(direccion(1));
    const r = await correr();
    expect(JSON.stringify(r)).not.toContain('fcm');
    for (const e of espias) {
      expect(e).not.toHaveBeenCalled();
      e.mockRestore();
    }
  });
});

describe('caducidad', () => {
  it('borra a quien lleva mucho sin un aviso', async () => {
    const vieja = new Date(Date.parse(HOY) - (parametros.ALERTAS_CADUCIDAD_DIAS + 1) * 864e5);
    suscribir(db, 1, [2], { avisada: vieja.toISOString().slice(0, 10) });
    suscribir(db, 2, [2]);
    expect(await correr()).toMatchObject({ borradas: 1 });
    expect(filas(db).map((f) => f.id)).toEqual([idDe(2)]);
  });
  it('borra aunque las alertas estén apagadas, falte la llave, sea de noche o el dato sea viejo', async () => {
    for (const o of [
      { activas: false },
      { privada: undefined },
      { ahora: new Date('2026-12-31T08:00:00Z') },
      { ahora: new Date('2027-01-10T00:45:00Z') },
    ]) {
      suscribir(db, 1, [2], { avisada: '2026-01-01' });
      expect(await correr(o)).toMatchObject({ borradas: 1, enviados: 0 });
      expect(filas(db)).toEqual([]);
      expect(db.prepare('SELECT * FROM seguidas_push').all()).toEqual([]);
    }
  });
});

describe('dos corridas a la vez', () => {
  it('mandan un solo aviso', async () => {
    suscribir(db, 1, [1]);
    cambiar(db, 1, 2200);
    await Promise.all([correr(), correr()]);
    expect(pedidas).toHaveLength(1);
  });
});

describe('textoAviso', () => {
  const baja = { nombre: 'Av. Benito Juárez 107', centavos: 2260, antes: 2300 };
  it('dice cuánto, dónde, de cuándo es y de quién es el dato', () => {
    expect(textoAviso([baja], 'regular', HOY)).toEqual({
      titulo: 'Bajó $0.40 la regular',
      cuerpo: 'Av. Benito Juárez 107: $22.60. Dato del 30 de diciembre de 2026. Fuente: CNE.',
    });
  });
  it('con varias, la que más bajó y cuántas más', () => {
    const otra = { nombre: 'Gasolinera PL/2', centavos: 2210, antes: 2310 };
    const t = textoAviso([baja, otra, baja], 'diesel', HOY);
    expect(t.titulo).toBe('Bajó $1.00 el diésel');
    expect(t.cuerpo).toMatch(/^Gasolinera PL\/2: \$22\.10, y bajaron 2 más\./);
  });
});

it('las consultas entran por índice: ninguna recorre precios, estaciones ni periodos', () => {
  for (const [nombre, sql] of Object.entries(CONSULTAS_AVISAR)) {
    const plan = (
      db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as {
        detail: string;
      }[]
    ).map((f) => f.detail);
    for (const paso of plan)
      expect(paso, nombre).not.toMatch(
        /SCAN (?!json_each|j\b|i\b|ingestas|CONSTANT|version_datos|v\b)/,
      );
  }
});
