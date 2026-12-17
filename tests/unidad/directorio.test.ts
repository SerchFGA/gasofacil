// T-008 PR B (RF-004, RN-03, RN-05): dirección de cada estación desde un extracto del DENUE del
// INEGI, por vecino mutuo, contra SQLite con las migraciones reales y contra el D1 falso. El
// extracto es inventado: calles, colonias y CP no son de ninguna estación real.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  CONSULTAS_DIRECTORIO,
  correrDirectorio,
  filaDireccion,
  umbralesDirectorioDe,
  type UmbralesDirectorio,
} from '../../scripts/directorio/asignar.ts';
import {
  cargarExtracto,
  COLUMNAS_EXTRACTO,
  crearExtractor,
  escribirExtracto,
  leerConfigDirectorio,
  leerExtracto,
  type ConfigDirectorio,
  type UnidadDenue,
} from '../../scripts/directorio/extracto.ts';
import { extraerArchivo } from '../../scripts/directorio/extraer.ts';
import { emparejar } from '../../scripts/directorio/emparejar.ts';
import { baseSqlite, type BaseGeo } from '../../scripts/geografia/asignar.ts';
import { clienteD1 } from '../../scripts/ingesta/db-d1.ts';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { correrIngesta } from '../../scripts/ingesta/ingesta.ts';
import { leerParametros, umbralesDe } from '../../scripts/ingesta/parametros.ts';
import { d1Falso } from './apoyo/d1-falso.ts';

const PARAMS = leerParametros(readFileSync('config/parametros.json', 'utf8'));
const PRECIOS = readFileSync('tests/fixtures/prices.xml', 'utf8');
const UBICACIONES = readFileSync('tests/fixtures/places.xml', 'utf8');
const AHORA = new Date('2026-12-17T01:00:00Z');
const UMBRALES_INGESTA = { ...umbralesDe(PARAMS), cuarentenaPct: 20, variacionConteoPct: 20 };
// El fixture es chico (4 de unas 10 estaciones con dirección): el freno real se prueba aparte.
const UMBRALES: UmbralesDirectorio = { ...umbralesDirectorioDe(PARAMS), minConDireccionPct: 20 };

/** Municipio de cada estación del fixture, como lo dejaría la geografía. */
const MUN: Record<number, string> = {
  1001: '09015',
  1002: '19039',
  1003: '14039',
  1004: '21114',
  1005: '31050',
  1006: '30193',
  1009: '08019',
};
const COORD: Record<number, [number, number]> = {
  1001: [19.4326, -99.1332],
  1002: [25.6866, -100.3161],
  1003: [20.6597, -103.3496],
  1004: [19.0414, -98.2063],
  1005: [20.9674, -89.5926],
  1009: [28.6353, -106.0889],
};

/** Una unidad del DENUE `metros` al norte de la estación `id`. */
function unidad(id: number, metros: number, c: Partial<UnidadDenue> = {}): UnidadDenue {
  const [lat, lon] = COORD[id]!;
  const mun = MUN[id]!;
  return {
    cveEnt: mun.slice(0, 2),
    cveMun: mun.slice(2),
    tipoVial: 'AVENIDA',
    calle: `CALLE INVENTADA ${id}`,
    numero: '123',
    tipoAsent: 'COLONIA',
    colonia: `COLONIA INVENTADA ${id}`,
    cp: '01234',
    lat: Number((lat + metros / 111_320).toFixed(7)),
    lon,
    ...c,
  };
}

const UNIDADES: UnidadDenue[] = [
  unidad(1001, 20, { calle: 'BENITO JUÁREZ', colonia: 'CENTRO', cp: '06000' }),
  unidad(1002, 45, { numero: null }),
  unidad(1003, 60), // fuera de la tolerancia de 50 m
  unidad(1004, 10, { cveMun: '115' }), // en otro municipio: se descarta
  unidad(1005, 30, { tipoVial: null, calle: null, numero: null }), // sin calle
  unidad(1009, 5, { calle: 'ÑANDÚ', colonia: 'LA PEÑA' }),
];

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

function preparar(unidades = UNIDADES, edicion = 'prueba-2026-05') {
  const texto = escribirExtracto(unidades);
  const config: ConfigDirectorio = {
    edicion,
    fuente: 'Extracto inventado de prueba',
    bucket: 'gasofacil-crudo',
    llave: `directorio/${edicion}/denue-468411.csv.gz`,
    sha256: sha(texto),
    filas: unidades.length,
  };
  const objetos = new Map([[config.llave, new Uint8Array(gzipSync(texto))]]);
  const pedidas: string[] = [];
  const obtener = async (llave: string) => {
    pedidas.push(llave);
    const b = objetos.get(llave);
    if (!b) throw new Error(`No existe ${llave}.`);
    return b;
  };
  return { config, texto, objetos, pedidas, obtener };
}
type Extracto = ReturnType<typeof preparar>;

function nuevaBase(dir = 'migrations') {
  const db = abrirSqlite(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  aplicarMigraciones(db, dir);
  return db;
}

function baseConFixture(dir = 'migrations') {
  const db = nuevaBase(dir);
  correrIngesta({
    db,
    preciosXml: PRECIOS,
    ubicacionesXml: UBICACIONES,
    fechaCne: '2026-12-15',
    umbrales: UMBRALES_INGESTA,
    ahora: new Date('2026-12-16T00:30:00Z'),
  });
  const poner = db.prepare('UPDATE estaciones SET cve_ent = ?, cve_mun = ? WHERE place_id = ?');
  for (const [id, mun] of Object.entries(MUN)) poner.run(mun.slice(0, 2), mun.slice(2), Number(id));
  return db;
}

/** Una estación nueva (como la daría de alta la ingesta), con razón social inventada. */
function altaEstacion(db: DatabaseSync, id: number, lat: number, lon: number, mun: string) {
  db.prepare(
    `INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada)
     VALUES (?, ?, 'EMPRESA INVENTADA SA DE CV', ?, ?, ?, ?, '2026-12-16', '2026-12-16')`,
  ).run(id, `PL/${id}/EXP/ES/2026`, lat, lon, mun.slice(0, 2), mun.slice(2));
}

const correr = (
  db: DatabaseSync,
  p: Extracto = preparar(),
  umbrales: UmbralesDirectorio = UMBRALES,
  base: BaseGeo = baseSqlite(db),
  pagina?: number,
) =>
  correrDirectorio({
    base,
    config: p.config,
    cargarExtracto: () => cargarExtracto(p.config, p.obtener),
    umbrales,
    ahora: AHORA,
    pagina,
  });

interface Direccion {
  place_id: number;
  edicion: string;
  eval_lat: number | null;
  eval_lon: number | null;
  eval_baja: number;
  eval_mun: string | null;
  distancia: number | null;
  tipo_vial: string | null;
  calle: string | null;
  numero: string | null;
  tipo_asent: string | null;
  colonia: string | null;
  cp: string | null;
}
const direccion = (db: DatabaseSync, id: number) =>
  db.prepare('SELECT * FROM direcciones WHERE place_id = ?').get(id) as unknown as
    Direccion | undefined;
const contar = (db: DatabaseSync, sql: string) =>
  Number((db.prepare(sql).get() as { n: number }).n);
const volcar = (db: DatabaseSync) => db.prepare('SELECT * FROM direcciones ORDER BY 1').all();
const conCalle = (db: DatabaseSync) =>
  db
    .prepare('SELECT place_id FROM direcciones WHERE calle IS NOT NULL ORDER BY 1')
    .all()
    .map((f) => Number(f.place_id));
const PENDIENTES = `SELECT count(*) AS n FROM estaciones e LEFT JOIN direcciones d ON d.place_id = e.place_id
  WHERE d.place_id IS NULL OR d.edicion IS NOT 'prueba-2026-05' OR d.eval_lat IS NOT e.lat
     OR d.eval_lon IS NOT e.lon OR d.eval_baja IS NOT (e.baja IS NOT NULL)
     OR d.eval_mun IS NOT (e.cve_ent || e.cve_mun)`;

describe('extracto del DENUE', () => {
  it('ida y vuelta: escribir y leer da las mismas unidades, con Ñ y acentos', () => {
    expect(leerExtracto(escribirExtracto(UNIDADES))).toEqual(UNIDADES);
  });

  it('exige el encabezado exacto: una columna de más (o con datos personales) se rechaza', () => {
    const texto = escribirExtracto(UNIDADES);
    const [cabeza, ...resto] = texto.split('\n');
    const conTelefono = [`${cabeza},telefono`, ...resto.map((l) => (l ? `${l},5550000000` : l))];
    expect(() => leerExtracto(conTelefono.join('\n'))).toThrow(/encabezado/);
    expect(() => leerExtracto(texto.replace('nom_vial', 'raz_social'))).toThrow(/encabezado/);
  });

  it('un error de formato cita la línea, nunca su contenido', () => {
    const texto = escribirExtracto(UNIDADES).replace('BENITO JUÁREZ', 'BENITO JUÁREZ","SOBRA');
    let mensaje = '';
    try {
      leerExtracto(texto);
    } catch (e) {
      mensaje = (e as Error).message;
    }
    expect(mensaje).toMatch(/línea 2/);
    expect(mensaje).not.toMatch(/BENITO|SOBRA/);
  });

  it('cargarExtracto verifica la huella y el conteo antes de entregar algo', async () => {
    const p = preparar();
    expect(await cargarExtracto(p.config, p.obtener)).toEqual(UNIDADES);
    await expect(
      cargarExtracto({ ...p.config, sha256: 'a'.repeat(64) }, p.obtener),
    ).rejects.toThrow(/huella/);
    await expect(cargarExtracto({ ...p.config, filas: 99 }, p.obtener)).rejects.toThrow(/99/);
  });

  it('config/directorio.json real es válido y apunta al bucket de R2', () => {
    const c = leerConfigDirectorio(readFileSync('config/directorio.json', 'utf8'));
    expect(c.bucket).toBe('gasofacil-crudo');
    expect(c.llave.startsWith(`directorio/${c.edicion}/`)).toBe(true);
    expect(c.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(c.filas).toBeGreaterThan(10_000);
  });
});

describe('extracción del archivo masivo del INEGI', () => {
  // Encabezado real del DENUE (05/2026); las filas son inventadas.
  const CABEZA_INEGI =
    'id,clee,nom_estab,raz_social,codigo_act,nombre_act,per_ocu,tipo_vial,nom_vial,tipo_v_e_1,nom_v_e_1,tipo_v_e_2,nom_v_e_2,tipo_v_e_3,nom_v_e_3,numero_ext,letra_ext,edificio,edificio_e,numero_int,letra_int,tipo_asent,nomb_asent,tipoCenCom,nom_CenCom,num_local,cod_postal,cve_ent,entidad,cve_mun,municipio,cve_loc,localidad,ageb,manzana,telefono,correoelec,www,tipoUniEco,latitud,longitud,fecha_alta';
  const filaInegi = (c: Record<string, string>) =>
    CABEZA_INEGI.split(',')
      .map((k) => c[k] ?? '')
      .map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
      .join(',');
  const BASE = {
    id: '1',
    nom_estab: 'GASOLINERA DE JUAN PÉREZ',
    raz_social: 'JUAN PÉREZ GARCÍA',
    codigo_act: '468411',
    tipo_vial: 'AVENIDA',
    nom_vial: 'ÑANDÚ, PONIENTE',
    numero_ext: '45',
    tipo_asent: 'COLONIA',
    nomb_asent: 'LA PEÑA',
    cod_postal: '45000',
    cve_ent: '14',
    cve_mun: '039',
    telefono: '3300000000',
    correoelec: 'juan@example.com',
    www: 'example.com',
    latitud: '20.6597',
    longitud: '-103.3496',
  };
  const LINEAS = [
    CABEZA_INEGI,
    filaInegi(BASE),
    filaInegi({ ...BASE, codigo_act: '467111' }), // otra actividad
    filaInegi({ ...BASE, nom_vial: 'NINGUNO', numero_ext: 'SN', cod_postal: '4500' }),
    filaInegi({ ...BASE, latitud: '0', longitud: '0' }), // sin coordenadas: se omite
  ];

  it('solo toma la clase 468411, sanea y nunca copia nombre, razón social ni contacto', () => {
    const ex = crearExtractor();
    for (const l of LINEAS) ex.linea(l);
    expect(ex.unidades).toHaveLength(2);
    expect(ex.unidades[0]).toEqual({
      cveEnt: '14',
      cveMun: '039',
      tipoVial: 'AVENIDA',
      calle: 'ÑANDÚ, PONIENTE',
      numero: '45',
      tipoAsent: 'COLONIA',
      colonia: 'LA PEÑA',
      cp: '45000',
      lat: 20.6597,
      lon: -103.3496,
    });
    expect(ex.unidades[1]).toMatchObject({ calle: null, numero: null, cp: null });
    const salida = escribirExtracto(ex.unidades);
    expect(salida.split('\n')[0]).toBe(COLUMNAS_EXTRACTO.join(','));
    expect(salida).not.toMatch(/JUAN|PÉREZ|3300000000|example/);
  });

  it('el archivo del INEGI se lee en latin1 y la salida es gzip con su huella', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'denue-'));
    try {
      const entrada = join(dir, 'denue.csv');
      const salida = join(dir, 'extracto.csv.gz');
      writeFileSync(entrada, Buffer.from(LINEAS.join('\r\n') + '\r\n', 'latin1'));
      const r = await extraerArchivo(entrada, salida);
      const texto = gunzipSync(readFileSync(salida)).toString('utf8');
      expect(r).toEqual({ filas: 2, sha256: sha(texto) });
      expect(leerExtracto(texto)[0]!.colonia).toBe('LA PEÑA');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Revisión de privacidad del 2026-12-17: en el DENUE real hay calles y colonias capturadas con
  // la razón social o el nombre del establecimiento. Se comparan en memoria y nunca se copian.
  it('una calle o colonia que repite la razón social o el nombre del establecimiento se descarta', () => {
    const ex = crearExtractor();
    for (const l of [
      CABEZA_INEGI,
      filaInegi({ ...BASE, nom_vial: 'JUAN PÉREZ GARCÍA' }), // igual a la razón social
      filaInegi({ ...BASE, nomb_asent: 'Gasolinera de Juan Perez' }), // nombre, otra grafía
      filaInegi({ ...BASE, nom_vial: 'JUAN PEREZ GARCIA ESTACION 5' }), // la contiene
      filaInegi({
        ...BASE,
        raz_social: 'SERVICIOS DEL NORTE SA DE CV',
        nomb_asent: 'SERVICIOS DEL NORTE, S.A. DE C.V.',
      }),
      filaInegi({
        ...BASE,
        raz_social: 'OTRA SA',
        nom_estab: 'OTRA',
        nom_vial: 'GASOLINERA LA ROSA S. DE R.L.',
      }), // forma societaria
    ])
      ex.linea(l);
    expect(ex.unidades.map((u) => [u.calle, u.colonia])).toEqual([
      [null, 'LA PEÑA'],
      ['ÑANDÚ, PONIENTE', null],
      [null, 'LA PEÑA'],
      ['ÑANDÚ, PONIENTE', null],
      [null, 'LA PEÑA'],
    ]);
    expect(escribirExtracto(ex.unidades)).not.toMatch(/JUAN|P[EÉ]REZ|NORTE|ROSA/i);
    // Revisión de la punta (2026-12-17): se compara por palabras compartidas con la razón social
    // o con el nombre del establecimiento (el DENUE casi nunca trae la forma societaria, y 2,095
    // unidades no traen razón social). Dos palabras o más en común, sin contar partículas ni
    // genéricos, descartan el campo: en otro orden, truncado o dentro de un texto más largo.
    const palabras = crearExtractor();
    palabras.linea(CABEZA_INEGI);
    for (const [raz, estab, calle, colonia] of [
      ['MARÍA LÓPEZ SOTO', '', 'LÓPEZ SOTO', 'MARÍA LÓPEZ'],
      ['', 'GASOLINERA MARIA LOPEZ SOTO', 'NIÑOS HÉROES', 'MARIA LOPEZ SOTO'],
      ['', 'GASOLINERA MARIA LOPEZ SOTO', 'LOPEZ SOTO MARIA', 'MARIA LOPEZ S'],
      ['GASOLINERA LÓPEZ SOTO SA DE CV', '', 'LÓPEZ SOTO', 'CENTRO'],
      ['', 'SERVICIO QUIMERA', 'AV DE LA QUIMERA', 'QUIMERA'], // una palabra en común: se queda
      // Revisión de la v3: el nombre completo dentro de un texto más largo, aunque tenga una sola
      // palabra significativa; un fragmento de una razón social de persona; y un corte a media
      // palabra.
      ['', 'GASOLINERA ZARAGOZI', 'CARRETERA KM 5 GASOLINERA ZARAGOZI', 'CENTRO'],
      ['COMBUSTIBLES ZETA SA DE CV', '', 'LOCAL COMBUSTIBLES ZETA', 'CENTRO'],
      ['JUAN DE LA QUIMERA', '', 'MORELOS', 'DE LA QUIMERA'],
      ['MARIA LOPEZ SOTO', '', 'MARIA LOPE', 'CENTRO'],
    ])
      palabras.linea(
        filaInegi({
          ...BASE,
          raz_social: raz!,
          nom_estab: estab!,
          nom_vial: calle!,
          nomb_asent: colonia!,
        }),
      );
    expect(palabras.unidades.map((u) => [u.calle, u.colonia])).toEqual([
      [null, null],
      ['NIÑOS HÉROES', null],
      [null, null],
      [null, 'CENTRO'],
      ['AV DE LA QUIMERA', 'QUIMERA'],
      [null, 'CENTRO'],
      [null, 'CENTRO'],
      ['MORELOS', null],
      [null, 'CENTRO'],
    ]);
    // Formas societarias abreviadas que también descartan el campo.
    const formas = crearExtractor();
    formas.linea(CABEZA_INEGI);
    for (const colonia of ['EJIDO EL ROSAL SPR DE RL', 'UNIÓN DE PRODUCTORES AC', 'EL ROBLE S.C.'])
      formas.linea(filaInegi({ ...BASE, raz_social: '', nom_estab: '', nomb_asent: colonia }));
    expect(formas.unidades.map((u) => u.colonia)).toEqual([null, null, null]);
    // Un topónimo común no se pierde porque se parezca a la razón social.
    const ok = crearExtractor();
    ok.linea(CABEZA_INEGI);
    ok.linea(filaInegi({ ...BASE, raz_social: 'SERVICIO HIDALGO SA DE CV', nom_vial: 'HIDALGO' }));
    expect(ok.unidades[0]!.calle).toBe('HIDALGO');
  });

  it('falla si al archivo del INEGI le falta una columna que se usa', () => {
    const ex = crearExtractor();
    expect(() => ex.linea(CABEZA_INEGI.replace(',cod_postal', ''))).toThrow(/cod_postal/);
  });
});

describe('emparejar (vecino mutuo)', () => {
  const est = (placeId: number, lat: number, lon: number, mun = '09015') => ({
    placeId,
    lat,
    lon,
    mun,
  });
  const u = (lat: number, lon: number, cveMun = '015') => ({
    ...unidad(1001, 0),
    cveMun,
    lat,
    lon,
  });

  it('la unidad va a la estación más cercana, y solo si es mutuo', () => {
    // A y B a 10 y 30 m de la unidad: la de A es mutua; B se queda sin dirección.
    const r = emparejar(
      [est(1, 19.4326, -99.1332), est(2, 19.4328, -99.1332)],
      [u(19.43269, -99.1332)],
      50,
    );
    expect([...r.pares.keys()]).toEqual([1]);
  });

  it('en un empate gana el place_id menor', () => {
    const r = emparejar(
      [est(7, 19.4326, -99.1332), est(3, 19.4326, -99.1332)],
      [u(19.4327, -99.1332)],
      50,
    );
    expect([...r.pares.keys()]).toEqual([3]);
  });

  it('una unidad de otro municipio se descarta y se cuenta', () => {
    const r = emparejar([est(1, 19.4326, -99.1332)], [u(19.4327, -99.1332, '016')], 50);
    expect(r.pares.size).toBe(0);
    expect(r.descartadasPorMunicipio).toBe(1);
  });

  it('una estación de otro municipio más cerca no le quita la unidad a la del municipio correcto', () => {
    // A (otro municipio) a 10 m y B (el de la unidad) a 30 m: B se queda con la unidad.
    const r = emparejar(
      [est(1, 19.4326 + 10 / 111_320, -99.1332, '09016'), est(2, 19.4326 + 30 / 111_320, -99.1332)],
      [u(19.4326 + 0 / 111_320, -99.1332)],
      50,
    );
    expect([...r.pares.keys()]).toEqual([2]);
    expect(r.descartadasPorMunicipio).toBe(1);
  });

  it('respeta la tolerancia', () => {
    const lejos = emparejar([est(1, 19.4326, -99.1332)], [u(19.4326 + 51 / 111_320, -99.1332)], 50);
    const cerca = emparejar([est(1, 19.4326, -99.1332)], [u(19.4326 + 49 / 111_320, -99.1332)], 50);
    expect(lejos.pares.size).toBe(0);
    expect(cerca.pares.get(1)!.distancia).toBeCloseTo(49, 0);
  });
});

describe('correrDirectorio con SQLite', () => {
  it('primera carga: dirección por vecino mutuo, una fila por estación y nada personal en el resumen', async () => {
    const db = baseConFixture();
    const p = preparar();
    const r = await correr(db, p);
    expect(r.estado).toBe('asignada');
    expect(conCalle(db)).toEqual([1001, 1002, 1009]);
    expect(direccion(db, 1001)).toMatchObject({
      tipo_vial: 'AVENIDA',
      calle: 'BENITO JUÁREZ',
      numero: '123',
      colonia: 'CENTRO',
      cp: '06000',
      eval_lat: 19.4326,
      eval_baja: 0,
      eval_mun: '09015',
    });
    expect(direccion(db, 1001)!.distancia).toBeCloseTo(20, 0);
    // 1005 se empareja sin calle; 1003 queda lejos; 1004 tiene la unidad en otro municipio.
    expect(direccion(db, 1005)).toMatchObject({ calle: null, colonia: 'COLONIA INVENTADA 1005' });
    expect(direccion(db, 1003)).toMatchObject({ distancia: null, calle: null });
    expect(direccion(db, 1004)).toMatchObject({ distancia: null, calle: null });
    expect(r.emparejadas).toBe(4);
    expect(r.descartadasPorMunicipio).toBe(1);
    const n = contar(db, 'SELECT count(*) AS n FROM estaciones');
    expect(contar(db, 'SELECT count(*) AS n FROM direcciones')).toBe(n);
    expect(contar(db, PENDIENTES)).toBe(0);
    expect(r.filasEscritas).toBe(n);
    expect(r.filasEstimadas).toBe(n);
    const json = JSON.stringify(r);
    for (const x of UNIDADES)
      for (const v of [x.calle, x.colonia]) if (v) expect(json).not.toContain(v);
  });

  it('una segunda corrida termina temprano: no baja el extracto ni escribe', async () => {
    const db = baseConFixture();
    const p = preparar();
    await correr(db, p);
    const antes = volcar(db);
    const pedidas = p.pedidas.length;
    const r = await correr(db, p);
    expect(r).toMatchObject({ estado: 'al-dia', pendientes: 0, filasEscritas: 0 });
    expect(p.pedidas.length).toBe(pedidas);
    expect(volcar(db)).toEqual(antes);
  });

  it('una estación nueva más cercana se queda con la unidad y la otra la pierde, igual que desde cero', async () => {
    const db = baseConFixture();
    await correr(db);
    altaEstacion(db, 2001, 19.4326 + 15 / 111_320, -99.1332, '09015');
    const r = await correr(db);
    expect(r.estado).toBe('asignada');
    expect(direccion(db, 2001)).toMatchObject({ calle: 'BENITO JUÁREZ' });
    expect(direccion(db, 1001)).toMatchObject({ calle: null, distancia: null });
    // Solo cambian las dos estaciones involucradas.
    expect(r.filasEscritas).toBe(2);

    const desdeCero = baseConFixture();
    altaEstacion(desdeCero, 2001, 19.4326 + 15 / 111_320, -99.1332, '09015');
    await correr(desdeCero);
    expect(volcar(db)).toEqual(volcar(desdeCero));
  });

  it('una baja pierde la dirección y no compite; al reactivarse vuelve a competir (empate: place_id menor)', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare("UPDATE estaciones SET baja = '2026-12-16' WHERE place_id = 1001").run();
    altaEstacion(db, 2001, 19.4326, -99.1332, '09015'); // permiso nuevo en el mismo predio
    await correr(db);
    expect(direccion(db, 1001)).toMatchObject({ eval_baja: 1, calle: null, distancia: null });
    expect(direccion(db, 2001)).toMatchObject({ calle: 'BENITO JUÁREZ' });
    expect(contar(db, PENDIENTES)).toBe(0);

    db.prepare('UPDATE estaciones SET baja = NULL WHERE place_id = 1001').run();
    expect(contar(db, PENDIENTES)).toBe(1);
    await correr(db);
    expect(direccion(db, 1001)).toMatchObject({ eval_baja: 0, calle: 'BENITO JUÁREZ' });
    expect(direccion(db, 2001)).toMatchObject({ calle: null });
  });

  it('coordenadas que dejan de servir conservan la dirección y dejan de estar pendientes', async () => {
    const db = baseConFixture();
    await correr(db);
    const antes = direccion(db, 1001)!;
    db.prepare('UPDATE estaciones SET lat = NULL, lon = NULL WHERE place_id = 1001').run();
    const r = await correr(db);
    expect(r.conservadas).toBe(1);
    expect(direccion(db, 1001)).toEqual({ ...antes, eval_lat: null, eval_lon: null });
    expect(contar(db, PENDIENTES)).toBe(0);
    db.prepare('UPDATE estaciones SET lat = 0, lon = 0 WHERE place_id = 1001').run();
    await correr(db);
    expect(direccion(db, 1001)).toMatchObject({ calle: 'BENITO JUÁREZ', eval_lat: 0 });
    expect((await correr(db)).estado).toBe('al-dia');
  });

  // Revisión de la punta del 2026-12-17: una unidad sin razón social y con un nombre de
  // establecimiento que solo comparte un apellido deja pasar en la colonia el nombre del
  // permisionario de la CNE. Se cruza contra la razón social de la estación emparejada, en memoria.
  const PERSONA = 'ROSENDO QUINTERO ALBARRÁN'; // inventada
  // Con una sola unidad, el freno de cobertura del fixture detendría la corrida.
  const SIN_FRENO: UmbralesDirectorio = { ...UMBRALES, minConDireccionPct: 0 };
  const conPersona = (db: DatabaseSync, id = 1001) =>
    db.prepare('UPDATE estaciones SET razon_social = ? WHERE place_id = ?').run(PERSONA, id);

  it('una calle o colonia con el nombre del permisionario de la CNE se descarta, aunque traiga errata', async () => {
    const db = baseConFixture();
    conPersona(db);
    conPersona(db, 1009);
    const p = preparar([
      unidad(1001, 20, { calle: 'BENITO JUÁREZ', colonia: 'ROSENDO QUINTERO ALBARAN' }),
      unidad(1002, 45),
      unidad(1009, 5, { calle: 'QUINTERO ROSENDO', colonia: 'LA PEÑA' }),
    ]);
    const r = await correr(db, p);
    expect(r.estado).toBe('asignada');
    expect(direccion(db, 1001)).toMatchObject({ calle: 'BENITO JUÁREZ', colonia: null });
    expect(direccion(db, 1009)).toMatchObject({ calle: null, colonia: 'LA PEÑA' });
    expect(JSON.stringify(r)).not.toMatch(/QUINTERO|ROSENDO/);
    expect(r.sinNombreCne).toBe(2);
  });

  it('con la CNE, una letra de diferencia en palabras de 5 letras o más también cuenta', async () => {
    // Erratas de captura: ninguna de estas tiene dos palabras idénticas al permisionario.
    for (const colonia of [
      'ROSENDO QUINTERRO',
      'ROCENDO QUINTERO ALBARAN',
      'QUINTERO ALBARAN',
      'ROCENDO KINTERO ALBARAN',
    ]) {
      const db = baseConFixture();
      conPersona(db);
      await correr(db, preparar([unidad(1001, 20, { colonia })]), SIN_FRENO);
      expect(direccion(db, 1001)!.colonia, colonia).toBeNull();
    }
  });

  it('con la CNE, el fragmento de una razón de persona se descarta aunque sean partículas y una palabra', async () => {
    const db = baseConFixture();
    db.prepare(
      "UPDATE estaciones SET razon_social = 'JULIA DE LA ROSA' WHERE place_id = 1001",
    ).run();
    await correr(db, preparar([unidad(1001, 20, { colonia: 'DE LA ROSA' })]), SIN_FRENO);
    expect(direccion(db, 1001)!.colonia).toBeNull();
  });

  it('con la CNE, las palabras distintas de 5 letras o más no se confunden', async () => {
    const db = baseConFixture();
    conPersona(db);
    // QUINTANA y ALBERCA están a más de una letra; ROSAS es de 5 pero no se parece a ROSENDO.
    await correr(
      db,
      preparar([unidad(1001, 20, { calle: 'QUINTANA ROO', colonia: 'ALBERCA ROSAS' })]),
      SIN_FRENO,
    );
    expect(direccion(db, 1001)).toMatchObject({ calle: 'QUINTANA ROO', colonia: 'ALBERCA ROSAS' });
  });

  it('el cruce con la razón social de una sociedad no tira un topónimo de una palabra', async () => {
    const db = baseConFixture();
    db.prepare(
      "UPDATE estaciones SET razon_social = 'SERVICIO LAS PALMAS SA DE CV' WHERE place_id = 1001",
    ).run();
    const p = preparar([unidad(1001, 20, { calle: 'PALMAS', colonia: 'LAS PALMAS' })]);
    expect((await correr(db, p, SIN_FRENO)).estado).toBe('asignada');
    expect(direccion(db, 1001)).toMatchObject({ calle: 'PALMAS', colonia: 'LAS PALMAS' });
  });

  it('una dirección conservada también se cruza con la razón social de la CNE', async () => {
    const db = baseConFixture();
    const p = preparar([unidad(1001, 20, { colonia: 'ROSENDO QUINTERO ALBARAN' })]);
    await correr(db, p, SIN_FRENO);
    expect(direccion(db, 1001)!.colonia).toBe('ROSENDO QUINTERO ALBARAN');
    conPersona(db);
    db.prepare('UPDATE estaciones SET lat = NULL, lon = NULL WHERE place_id = 1001').run();
    const r = await correr(db, p, SIN_FRENO);
    expect(r.conservadas).toBe(1);
    expect(direccion(db, 1001)).toMatchObject({ calle: 'CALLE INVENTADA 1001', colonia: null });
  });

  it('un cambio de municipio deja pendiente a la estación y la reevalúa', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare("UPDATE estaciones SET cve_mun = '016' WHERE place_id = 1001").run();
    expect(contar(db, PENDIENTES)).toBe(1);
    await correr(db);
    expect(direccion(db, 1001)).toMatchObject({ eval_mun: '09016', calle: null });
  });

  it('con una edición nueva, una estación sin coordenadas útiles no arrastra la dirección vieja', async () => {
    // Si la conservara, la vista la publicaría con la edición nueva (RN-09 atribuiría mal).
    const db = baseConFixture();
    await correr(db);
    db.prepare('UPDATE estaciones SET lat = NULL, lon = NULL WHERE place_id = 1001').run();
    await correr(db);
    expect(direccion(db, 1001)).toMatchObject({
      calle: 'BENITO JUÁREZ',
      edicion: 'prueba-2026-05',
    });
    const r = await correr(db, preparar(UNIDADES, 'prueba-2026-11'));
    expect(r.conservadas).toBe(0);
    expect(direccion(db, 1001)).toMatchObject({
      calle: null,
      distancia: null,
      edicion: 'prueba-2026-11',
    });
  });

  it('una edición nueva reevalúa todo y reescribe cada fila una vez', async () => {
    const db = baseConFixture();
    await correr(db);
    const r = await correr(db, preparar(UNIDADES, 'prueba-2026-11'));
    expect(r.estado).toBe('asignada');
    expect(r.filasEscritas).toBe(contar(db, 'SELECT count(*) AS n FROM estaciones'));
    expect(
      contar(db, "SELECT count(*) AS n FROM direcciones WHERE edicion <> 'prueba-2026-11'"),
    ).toBe(0);
  });

  it('el freno de cobertura detiene la corrida sin escribir', async () => {
    const db = baseConFixture();
    const r = await correr(db, preparar(), { ...UMBRALES, minConDireccionPct: 90 });
    expect(r.estado).toBe('abortada');
    expect(r.motivos.join(' ')).toMatch(/90%/);
    expect(contar(db, 'SELECT count(*) AS n FROM direcciones')).toBe(0);
  });

  it('el límite diario de escrituras cuenta lo que la ingesta ya escribió hoy', async () => {
    // La ingesta del fixture corre el 2026-12-16 (UTC). Un límite que alcanza para el directorio
    // solo, pero no para el directorio más la ingesta de ese día, aborta ese día y pasa al otro.
    const p = preparar();
    const estimadas = (await correr(baseConFixture(), p)).filasEstimadas;
    const limite = { ...UMBRALES, limiteEscriturasDia: estimadas + 5 };
    const db = baseConFixture();
    const ingestaHoy = contar(
      db,
      "SELECT coalesce(sum(filas_escritas), 0) AS n FROM ingestas WHERE substr(cargada_en, 1, 10) = '2026-12-16'",
    );
    expect(ingestaHoy).toBeGreaterThan(5);
    const mismoDia = await correrDirectorio({
      base: baseSqlite(db),
      config: p.config,
      cargarExtracto: () => cargarExtracto(p.config, p.obtener),
      umbrales: limite,
      ahora: new Date('2026-12-16T05:00:00Z'),
    });
    expect(mismoDia.estado).toBe('abortada');
    expect(mismoDia.motivos.join(' ')).toMatch(/límite de escrituras/);
    expect(contar(db, 'SELECT count(*) AS n FROM direcciones')).toBe(0);
    expect((await correr(db, p, limite)).estado).toBe('asignada');
  });

  it('un extracto con otra huella detiene todo antes de escribir', async () => {
    const db = baseConFixture();
    const p = preparar();
    p.objetos.set(p.config.llave, new Uint8Array(gzipSync(escribirExtracto(UNIDADES.slice(1)))));
    await expect(correr(db, p)).rejects.toThrow(/huella/);
    expect(contar(db, 'SELECT count(*) AS n FROM direcciones')).toBe(0);
  });

  it('sin la migración 0004 falla con un mensaje claro', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mig-'));
    try {
      for (const f of ['0001_inicial.sql', '0002_periodos.sql', '0003_geografia.sql'])
        copyFileSync(join('migrations', f), join(dir, f));
      const db = baseConFixture(dir);
      await expect(correr(db)).rejects.toThrow(/0004/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('repetir la misma escritura no escribe nada', () => {
    const db = baseConFixture();
    const s = filaDireccion([
      1001,
      19.4326,
      -99.1332,
      null,
      '09015',
      'prueba-2026-05',
      20,
      'AVENIDA',
      'X',
      '1',
      'COLONIA',
      'Y',
      '06000',
    ]);
    expect(Number(db.prepare(s.sql).run(...s.params).changes)).toBe(1);
    expect(Number(db.prepare(s.sql).run(...s.params).changes)).toBe(0);
    // La guarda: si la estación cambió de coordenadas entre la lectura y la escritura, no escribe.
    const otra = filaDireccion([
      1002,
      1,
      1,
      null,
      '19039',
      'prueba-2026-05',
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(Number(db.prepare(otra.sql).run(...otra.params).changes)).toBe(0);
  });
});

describe('correrDirectorio contra el D1 falso', () => {
  it('da lo mismo que SQLite, en páginas chicas', async () => {
    const local = baseConFixture();
    await correr(local);
    const db = baseConFixture();
    const f = d1Falso(db);
    const r = await correr(
      db,
      preparar(),
      UMBRALES,
      clienteD1({ cuenta: 'c', base: 'b', token: 't', fetch: f.fetch }),
      3,
    );
    expect(r.estado).toBe('asignada');
    expect(volcar(db)).toEqual(volcar(local));
    // La razón social solo se lee, en la consulta de estaciones, para cruzarla en memoria con la
    // dirección: ninguna escritura la lleva, ni en el SQL ni en los parámetros, ni el resumen.
    const razones = db
      .prepare('SELECT DISTINCT razon_social AS r FROM estaciones')
      .all()
      .map((x) => String(x.r));
    expect(razones.length).toBeGreaterThan(0);
    for (const p of f.peticiones)
      for (const s of p.sentencias) {
        if (/razon/i.test(s.sql)) expect(s.sql).toBe(CONSULTAS_DIRECTORIO.estaciones);
        for (const v of s.params ?? [])
          if (typeof v === 'string') for (const x of razones) expect(v).not.toContain(x);
      }
    const json = JSON.stringify(r);
    for (const x of razones) expect(json).not.toContain(x);
  });

  it('un corte a la mitad se reanuda en la siguiente corrida', async () => {
    const local = baseConFixture();
    await correr(local);
    const db = baseConFixture();
    const cliente = (fallarEn?: number) =>
      clienteD1({
        cuenta: 'c',
        base: 'b',
        token: 't',
        fetch: d1Falso(db, { fallarEn }).fetch,
        maxFilasPorPeticion: 2,
      });
    // Las lecturas son las primeras peticiones; la que falla es una de escritura.
    await expect(correr(db, preparar(), UMBRALES, cliente(6))).rejects.toThrow(/D1 rechazó/);
    const parcial = contar(db, 'SELECT count(*) AS n FROM direcciones');
    expect(parcial).toBeGreaterThan(0);
    expect(parcial).toBeLessThan(contar(db, 'SELECT count(*) AS n FROM estaciones'));
    const r = await correr(db, preparar(), UMBRALES, cliente());
    expect(r.estado).toBe('asignada');
    expect(volcar(db)).toEqual(volcar(local));
  });
});
