// T-008 (RF-004, RF-005, RN-05): asignación de municipio a las estaciones y catálogo de estados y
// municipios, contra SQLite con las migraciones reales y contra el D1 falso. La capa es sintética:
// municipios cuadrados de 20 km alrededor de las estaciones del fixture, con el .prj real.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  baseSqlite,
  correrGeografia,
  umbralesGeoDe,
  type BaseGeo,
  type UmbralesGeo,
} from '../../scripts/geografia/asignar.ts';
import {
  cargarCapa,
  desdeCarpeta,
  desdeR2,
  huellaDe,
  leerConfigGeo,
  type ConfigGeo,
} from '../../scripts/geografia/capa.ts';
import { leerPrj, proyectarLcc } from '../../scripts/geografia/lcc.ts';
import { slugsEstados } from '../../scripts/geografia/slugs.ts';
import { clienteD1 } from '../../scripts/ingesta/db-d1.ts';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { correrIngesta } from '../../scripts/ingesta/ingesta.ts';
import { leerParametros, umbralesDe } from '../../scripts/ingesta/parametros.ts';
import { d1Falso } from './apoyo/d1-falso.ts';
import { construirDbf, construirShp, PRJ_INEGI, type Anillo } from './apoyo/shapefile.ts';

const PARAMS = leerParametros(readFileSync('config/parametros.json', 'utf8'));
const PRECIOS = readFileSync('tests/fixtures/prices.xml', 'utf8');
const UBICACIONES = readFileSync('tests/fixtures/places.xml', 'utf8');
const PRJ = leerPrj(PRJ_INEGI);
const AHORA = new Date('2026-12-16T01:00:00Z');
const LADO = 20_000;
const TIPOS = ['shp', 'dbf', 'prj', 'cpg'] as const;

// El fixture es chico: 3 de sus 10 estaciones no tienen coordenadas útiles (30%). Con el 2% real
// la primera carga se detendría; el freno se prueba abajo con un día de coordenadas invertidas.
const UMBRALES: UmbralesGeo = { ...umbralesGeoDe(PARAMS), maxSinMunicipioPct: 50 };
const UMBRALES_INGESTA = {
  ...umbralesDe(PARAMS),
  cuarentenaPct: 20,
  variacionConteoPct: 20,
};

interface MunicipioPrueba {
  cvegeo: string;
  nombre: string;
  lon: number;
  lat: number;
  /** Metros al este del punto donde empieza el cuadro: el punto queda fuera, a esa distancia. */
  fuera?: number;
}

const MUNICIPIOS: MunicipioPrueba[] = [
  { cvegeo: '09015', nombre: 'Cuauhtémoc', lon: -99.1332, lat: 19.4326 },
  { cvegeo: '19039', nombre: 'Monterrey', lon: -100.3161, lat: 25.6866 },
  { cvegeo: '14039', nombre: 'Guadalajara', lon: -103.3496, lat: 20.6597 },
  { cvegeo: '21114', nombre: 'Puebla', lon: -98.2063, lat: 19.0414 },
  { cvegeo: '31050', nombre: 'Mérida', lon: -89.5926, lat: 20.9674 },
  { cvegeo: '30193', nombre: 'Veracruz', lon: -96.1342, lat: 19.1738, fuera: 30 },
  { cvegeo: '08019', nombre: 'Chihuahua', lon: -106.0889, lat: 28.6353 },
  { cvegeo: '20318', nombre: 'San Pedro Mixtepec', lon: -97.1, lat: 16.0 },
  { cvegeo: '20319', nombre: 'San Pedro Mixtepec', lon: -96.3, lat: 16.3 },
];

const ENTIDADES: Record<string, string> = {
  '08': 'Chihuahua',
  '09': 'Ciudad de México',
  '14': 'Jalisco',
  '19': 'Nuevo León',
  '20': 'Oaxaca',
  '21': 'Puebla',
  '30': 'Veracruz de Ignacio de la Llave',
  '31': 'Yucatán',
};

function cuadroDe(m: MunicipioPrueba): Anillo {
  const [x, y] = proyectarLcc(m.lon, m.lat, PRJ);
  const x0 = m.fuera !== undefined ? x + m.fuera : x - LADO / 2;
  const y0 = y - LADO / 2;
  return [
    [x0, y0],
    [x0, y0 + LADO],
    [x0 + LADO, y0 + LADO],
    [x0 + LADO, y0],
    [x0, y0],
  ];
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** Capa sintética: config con sus huellas y un `obtener` que cuenta lo que se pidió. */
function preparar(marco = 'prueba', municipios = MUNICIPIOS, entidades = ENTIDADES) {
  const bytes = {
    shp: construirShp(municipios.map((m) => [cuadroDe(m)])),
    dbf: construirDbf(
      [
        ['CVEGEO', 5],
        ['CVE_ENT', 2],
        ['CVE_MUN', 3],
        ['NOMGEO', 40],
      ],
      municipios.map((m) => [m.cvegeo, m.cvegeo.slice(0, 2), m.cvegeo.slice(2), m.nombre]),
    ),
    prj: new TextEncoder().encode(PRJ_INEGI),
    cpg: new TextEncoder().encode('88591'),
  };
  const archivos = Object.fromEntries(
    TIPOS.map((t) => [t, { llave: `geografia/${marco}/00mun.${t}.gz`, sha256: sha(bytes[t]) }]),
  ) as ConfigGeo['archivos'];
  const config: ConfigGeo = {
    marco,
    fuente: 'Capa sintética de prueba',
    bucket: 'gasofacil-crudo',
    archivos,
    municipios: municipios.length,
    entidades,
  };
  const objetos = new Map<string, Uint8Array>(
    TIPOS.map((t) => [archivos[t].llave, gzipSync(bytes[t])]),
  );
  const pedidas: string[] = [];
  const obtener = async (llave: string) => {
    pedidas.push(llave);
    const b = objetos.get(llave);
    if (!b) throw new Error(`No existe ${llave}.`);
    return b;
  };
  return { config, bytes, objetos, pedidas, obtener };
}
type Capa = ReturnType<typeof preparar>;

function nuevaBase(dir = 'migrations') {
  const db = abrirSqlite(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  aplicarMigraciones(db, dir);
  return db;
}

function baseConFixture() {
  const db = nuevaBase();
  correrIngesta({
    db,
    preciosXml: PRECIOS,
    ubicacionesXml: UBICACIONES,
    fechaCne: '2026-12-15',
    umbrales: UMBRALES_INGESTA,
    ahora: new Date('2026-12-16T00:30:00Z'),
  });
  return db;
}

const correr = (
  db: DatabaseSync,
  p: Capa = preparar(),
  umbrales: UmbralesGeo = UMBRALES,
  base: BaseGeo = baseSqlite(db),
  pagina?: number,
) =>
  correrGeografia({
    base,
    config: p.config,
    cargarCapa: () => cargarCapa(p.config, p.obtener),
    umbrales,
    ahora: AHORA,
    pagina,
  });

interface EstacionGeo {
  cve_ent: string | null;
  cve_mun: string | null;
  lat: number | null;
  lon: number | null;
  geo_lat: number | null;
  geo_lon: number | null;
  geo_distancia: number | null;
  geo_marco: string | null;
}
const estacion = (db: DatabaseSync, id: number) =>
  db
    .prepare(
      'SELECT cve_ent, cve_mun, lat, lon, geo_lat, geo_lon, geo_distancia, geo_marco FROM estaciones WHERE place_id = ?',
    )
    .get(id) as unknown as EstacionGeo;
const contar = (db: DatabaseSync, sql: string, ...p: (string | number)[]) =>
  Number((db.prepare(sql).get(...p) as { n: number }).n);
const pendientes = (db: DatabaseSync, marco = 'prueba') =>
  contar(
    db,
    'SELECT count(*) AS n FROM estaciones WHERE NOT (geo_marco IS ? AND geo_lat IS lat AND geo_lon IS lon)',
    marco,
  );
/** Estaciones cuyo municipio no existe en el catálogo, o con una sola de las dos claves. */
const huerfanas = (db: DatabaseSync) =>
  contar(
    db,
    `SELECT count(*) AS n FROM estaciones e
     WHERE (e.cve_ent IS NULL) <> (e.cve_mun IS NULL)
        OR (e.cve_ent IS NOT NULL AND NOT EXISTS
             (SELECT 1 FROM municipios m WHERE m.cvegeo = e.cve_ent || e.cve_mun))`,
  );
const total = (db: DatabaseSync) => contar(db, 'SELECT count(*) AS n FROM estaciones');
const volcar = (db: DatabaseSync) => [
  db.prepare('SELECT * FROM entidades ORDER BY 1').all(),
  db.prepare('SELECT * FROM municipios ORDER BY 1').all(),
  db.prepare('SELECT * FROM capas_geo ORDER BY 1').all(),
  db
    .prepare(
      'SELECT place_id, cve_ent, cve_mun, geo_lat, geo_lon, geo_distancia, geo_marco FROM estaciones ORDER BY 1',
    )
    .all(),
];

describe('cargarCapa', () => {
  it('verifica las cuatro huellas y lee los nombres en latin1', async () => {
    const p = preparar();
    const capa = await cargarCapa(p.config, p.obtener);
    expect(capa.huella).toBe(huellaDe(p.config));
    expect(capa.marco).toBe('prueba');
    expect(capa.municipios).toHaveLength(9);
    expect(capa.municipios.find((m) => m.cvegeo === '31050')).toEqual({
      cvegeo: '31050',
      cveEnt: '31',
      cveMun: '050',
      nombre: 'Mérida',
    });
    expect(capa.entidades.map((e) => e.cveEnt).sort()).toEqual(Object.keys(ENTIDADES).sort());
    expect([...p.pedidas].sort()).toEqual(TIPOS.map((t) => p.config.archivos[t].llave).sort());
  });

  it('un archivo con otra huella detiene todo, aunque el .shp esté bien', async () => {
    const p = preparar();
    const otro = preparar('prueba', [
      ...MUNICIPIOS.slice(0, 8),
      { ...MUNICIPIOS[8]!, nombre: 'X' },
    ]);
    p.objetos.set(p.config.archivos.dbf.llave, otro.objetos.get(otro.config.archivos.dbf.llave)!);
    await expect(cargarCapa(p.config, p.obtener)).rejects.toThrow(/huella/);
  });

  it('falla si el conteo de municipios no es el de la config', async () => {
    const p = preparar();
    await expect(cargarCapa({ ...p.config, municipios: 2478 }, p.obtener)).rejects.toThrow(
      /municipios/,
    );
  });

  it('falla si un municipio es de un estado que no está en la config, o sobra un estado', async () => {
    const p = preparar();
    const sinYucatan = Object.fromEntries(Object.entries(ENTIDADES).filter(([k]) => k !== '31'));
    await expect(cargarCapa({ ...p.config, entidades: sinYucatan }, p.obtener)).rejects.toThrow(
      /31/,
    );
    await expect(
      cargarCapa({ ...p.config, entidades: { ...ENTIDADES, '32': 'Zacatecas' } }, p.obtener),
    ).rejects.toThrow(/32/);
  });

  it('desde una carpeta local acepta los archivos sin comprimir', async () => {
    const p = preparar();
    const dir = mkdtempSync(join(tmpdir(), 'capa-'));
    try {
      for (const t of TIPOS) writeFileSync(join(dir, `00mun.${t}`), p.bytes[t]);
      const capa = await cargarCapa(p.config, desdeCarpeta(dir));
      expect(capa.municipios).toHaveLength(9);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('desdeR2', () => {
  it('pide el objeto a la API de R2 con el token, sin codificar las diagonales de la llave', async () => {
    const vistas: { url: string; auth: string | null }[] = [];
    const fetchFalso = (async (url: string | URL | Request, init?: RequestInit) => {
      vistas.push({
        url: String(url),
        auth: new Headers(init?.headers).get('authorization'),
      });
      return new Response(gzipSync(Buffer.from('hola')), { status: 200 });
    }) as typeof fetch;
    const obtener = desdeR2({
      cuenta: 'cuenta',
      token: 'secreto',
      bucket: 'gasofacil-crudo',
      fetch: fetchFalso,
    });
    const b = await obtener('geografia/mg2025/00mun.cpg.gz');
    expect(Buffer.from(b)).toEqual(gzipSync(Buffer.from('hola')));
    expect(vistas).toEqual([
      {
        url: 'https://api.cloudflare.com/client/v4/accounts/cuenta/r2/buckets/gasofacil-crudo/objects/geografia/mg2025/00mun.cpg.gz',
        auth: 'Bearer secreto',
      },
    ]);
  });

  it('un rechazo de R2 da el estado HTTP y nunca el token', async () => {
    const obtener = desdeR2({
      cuenta: 'cuenta',
      token: 'secreto',
      bucket: 'gasofacil-crudo',
      fetch: (async () => new Response('no', { status: 403 })) as typeof fetch,
    });
    const error = await obtener('geografia/mg2025/00mun.shp.gz').catch((e: Error) => e);
    expect(String(error)).toMatch(/403/);
    expect(String(error)).not.toMatch(/secreto/);
  });
});

describe('config/geografia.json', () => {
  it('trae los 32 estados con slugs únicos, 2,478 municipios y las huellas de la capa en R2', () => {
    const c = leerConfigGeo(readFileSync('config/geografia.json', 'utf8'));
    expect(Object.keys(c.entidades)).toHaveLength(32);
    const estados = Object.entries(c.entidades).map(([cveEnt, nombre]) => ({ cveEnt, nombre }));
    expect(slugsEstados(estados).size).toBe(32);
    expect(c.municipios).toBe(2478);
    for (const t of TIPOS) {
      expect(c.archivos[t].sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(c.archivos[t].llave).toBe(`geografia/${c.marco}/00mun.${t}.gz`);
    }
    // La huella del .shp que se subió a R2 el 2026-12-16 y se verificó al bajarlo.
    expect(c.archivos.shp.sha256).toBe(
      'ef8911aa8ab487b8b8cb3f6f7567cb88c2294fb985d254dc02d530f66aeaf20b',
    );
  });

  it('rechaza una config incompleta o con una huella mal formada', () => {
    expect(() => leerConfigGeo('{}')).toThrow();
    const c = JSON.parse(readFileSync('config/geografia.json', 'utf8')) as {
      archivos: { dbf: { sha256: string } };
    };
    c.archivos.dbf.sha256 = 'abc';
    expect(() => leerConfigGeo(JSON.stringify(c))).toThrow(/dbf/);
  });

  it('los parámetros de la geografía salen de config/parametros.json', () => {
    const u = umbralesGeoDe(PARAMS);
    expect(u.toleranciaM).toBeGreaterThan(0);
    expect(u.maxSinMunicipioPct).toBeGreaterThan(0);
    expect(u.limiteEscriturasDia).toBe(PARAMS.LIMITE_ESCRITURAS_DIA);
  });
});

describe('correrGeografia contra SQLite', () => {
  it('primera carga: catálogo, municipio de cada estación con coordenadas y la marca de capa al final', async () => {
    const db = baseConFixture();
    const n = total(db);
    const p = preparar();
    const r = await correr(db, p);
    expect(r).toMatchObject({
      estado: 'asignada',
      marco: 'prueba',
      estaciones: n,
      pendientes: n,
      dentro: 6,
      cerca: 1,
      sinMunicipio: 0,
      catalogo: { entidades: 8, municipios: 9 },
    });
    expect(r.sinCoordenadas).toBe(n - 7);
    // D1 cuenta el índice del UNIQUE de cada tabla del catálogo; estaciones no tiene índices.
    expect(r.filasEstimadas).toBe(8 * 2 + 9 * 2 + n + 1);

    expect(estacion(db, 1001)).toMatchObject({
      cve_ent: '09',
      cve_mun: '015',
      geo_lat: 19.4326,
      geo_lon: -99.1332,
      geo_distancia: 0,
      geo_marco: 'prueba',
    });
    expect(estacion(db, 1006)).toMatchObject({ cve_ent: '30', cve_mun: '193' });
    expect(estacion(db, 1006).geo_distancia).toBeCloseTo(30, 0);
    // Fuera de México: sin municipio, pero ya evaluada con estas coordenadas.
    expect(estacion(db, 1008)).toMatchObject({
      cve_ent: null,
      cve_mun: null,
      geo_lat: 10.2,
      geo_distancia: null,
      geo_marco: 'prueba',
    });
    expect(pendientes(db)).toBe(0);
    expect(huerfanas(db)).toBe(0);
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const slug = (tabla: string, llave: string, v: string) =>
      (db.prepare(`SELECT slug FROM ${tabla} WHERE ${llave} = ?`).get(v) as { slug: string }).slug;
    expect(slug('entidades', 'cve_ent', '09')).toBe('ciudad-de-mexico');
    expect(slug('entidades', 'cve_ent', '30')).toBe('veracruz');
    expect(slug('municipios', 'cvegeo', '31050')).toBe('merida');
    expect(slug('municipios', 'cvegeo', '20318')).toBe('san-pedro-mixtepec-318');
    expect(slug('municipios', 'cvegeo', '20319')).toBe('san-pedro-mixtepec-319');

    expect(db.prepare('SELECT * FROM capas_geo').all()).toEqual([
      {
        marco: 'prueba',
        huella: huellaDe(p.config),
        entidades: 8,
        municipios: 9,
        cargada_en: AHORA.toISOString(),
      },
    ]);
    // El resumen va al registro público de Actions: nada de razones sociales (RN-03).
    const razones = (
      db.prepare('SELECT razon_social FROM estaciones').all() as { razon_social: string }[]
    ).map((f) => f.razon_social);
    expect(razones.length).toBe(n);
    for (const razon of razones) expect(JSON.stringify(r)).not.toContain(razon);
  });

  it('una segunda corrida sin pendientes no baja la capa ni escribe', async () => {
    const db = baseConFixture();
    const p = preparar();
    await correr(db, p);
    p.pedidas.length = 0;
    const r = await correr(db, p);
    expect(r).toMatchObject({ estado: 'al-dia', pendientes: 0, filasEscritas: 0 });
    // El resumen diario da el porcentaje real, no 0: 3 de 10 estaciones sin municipio.
    expect(r.sinMunicipioPct).toBe(Number(((100 * (total(db) - 7)) / total(db)).toFixed(2)));
    expect(p.pedidas).toEqual([]);
  });

  it('una estación que se mueve cambia de municipio y solo ella se reescribe', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare('UPDATE estaciones SET lat = 19.0414, lon = -98.2063 WHERE place_id = 1001').run();
    const r = await correr(db);
    expect(r).toMatchObject({
      estado: 'asignada',
      pendientes: 1,
      dentro: 1,
      catalogo: { entidades: 0, municipios: 0 },
      filasEstimadas: 1,
    });
    expect(estacion(db, 1001)).toMatchObject({ cve_ent: '21', cve_mun: '114', geo_lat: 19.0414 });
    expect(pendientes(db)).toBe(0);
  });

  // Decisión de Sergio (2026-12-16): una estación no se muda por un dato vacío.
  it('coordenadas que pasan a NULL, a (0, 0) o fuera de México conservan el municipio que tenía', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare('UPDATE estaciones SET lat = NULL, lon = NULL WHERE place_id = 1002').run();
    db.prepare('UPDATE estaciones SET lat = 0, lon = 0 WHERE place_id = 1003').run();
    db.prepare('UPDATE estaciones SET lat = 10.2, lon = -80.5 WHERE place_id = 1004').run();
    // 6 de 10 quedan sin coordenadas útiles: el freno del fixture se abre para este caso.
    const r = await correr(db, preparar(), { ...UMBRALES, maxSinMunicipioPct: 70 });
    expect(r).toMatchObject({ estado: 'asignada', pendientes: 3, sinCoordenadas: 3 });
    expect(estacion(db, 1002)).toMatchObject({
      cve_ent: '19',
      cve_mun: '039',
      geo_lat: null,
      geo_distancia: 0,
      geo_marco: 'prueba',
    });
    expect(estacion(db, 1003)).toMatchObject({ cve_ent: '14', cve_mun: '039', geo_lat: 0 });
    expect(estacion(db, 1004)).toMatchObject({ cve_ent: '21', cve_mun: '114', geo_lat: 10.2 });
    expect(pendientes(db)).toBe(0);
    expect(huerfanas(db)).toBe(0);

    // Cuando vuelven coordenadas útiles, se evalúa de nuevo con ellas.
    db.prepare('UPDATE estaciones SET lat = 19.4326, lon = -99.1332 WHERE place_id = 1002').run();
    await correr(db);
    expect(estacion(db, 1002)).toMatchObject({ cve_ent: '09', cve_mun: '015', geo_lat: 19.4326 });
  });

  it('el freno cuenta las estaciones al día que conservan un municipio sin coordenadas útiles', async () => {
    const db = baseConFixture();
    await correr(db);
    const n = total(db);
    const base = n - 7; // las que nunca tuvieron coordenadas útiles
    const pct = (k: number) => Number(((100 * k) / n).toFixed(2));
    const abierto = { ...UMBRALES, maxSinMunicipioPct: 90 };
    db.prepare('UPDATE estaciones SET lat = 0, lon = 0 WHERE place_id = 1002').run();
    expect((await correr(db, preparar(), abierto)).sinMunicipioPct).toBe(pct(base + 1));
    // Otro día, otra más: cuenta también la de ayer, que ya está al día con su municipio.
    db.prepare('UPDATE estaciones SET lat = 0, lon = 0 WHERE place_id = 1003').run();
    const limite = pct(base + 2);
    const detenida = await correr(db, preparar(), {
      ...UMBRALES,
      maxSinMunicipioPct: limite - 0.01,
    });
    expect(detenida).toMatchObject({ estado: 'abortada', sinMunicipioPct: limite });
    expect((await correr(db, preparar(), { ...UMBRALES, maxSinMunicipioPct: limite })).estado).toBe(
      'asignada',
    );
  });

  it('una estación que nunca tuvo coordenadas útiles sigue sin municipio', async () => {
    const db = baseConFixture();
    await correr(db);
    expect(estacion(db, 1008)).toMatchObject({ cve_ent: null, cve_mun: null });
    db.prepare('UPDATE estaciones SET lat = 0, lon = 0 WHERE place_id = 1008').run();
    await correr(db);
    expect(estacion(db, 1008)).toMatchObject({ cve_ent: null, cve_mun: null, geo_lat: 0 });
  });

  it('una estación que queda fuera de todo polígono pierde el municipio que tenía', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare('UPDATE estaciones SET lat = 24.0, lon = -110.0 WHERE place_id = 1003').run();
    const r = await correr(db);
    expect(r).toMatchObject({ estado: 'asignada', sinMunicipio: 1 });
    expect(estacion(db, 1003)).toMatchObject({
      cve_ent: null,
      cve_mun: null,
      geo_distancia: null,
      geo_lat: 24,
    });
  });

  it('una estación dada de baja también recibe municipio (su redirección lo necesita)', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare(
      "UPDATE estaciones SET baja = '2026-12-16', lat = 25.6866, lon = -100.3161 WHERE place_id = 1001",
    ).run();
    await correr(db);
    expect(estacion(db, 1001)).toMatchObject({ cve_ent: '19', cve_mun: '039' });
  });

  it('una estación nueva en (0, 0) no detiene la corrida: el freno mira todas las estaciones', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare(
      "INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, alta, actualizada) VALUES (2001, 'PL/2001', 'X', 0, 0, '2026-12-16', '2026-12-16')",
    ).run();
    const r = await correr(db);
    expect(r).toMatchObject({ estado: 'asignada', pendientes: 1, sinCoordenadas: 1 });
  });

  it('un día con latitud y longitud invertidas se detiene sin escribir nada', async () => {
    const db = baseConFixture();
    await correr(db);
    const antes = volcar(db);
    db.prepare('UPDATE estaciones SET lat = lon, lon = lat WHERE lat IS NOT NULL').run();
    const r = await correr(db);
    expect(r.estado).toBe('abortada');
    expect(r.filasEscritas).toBe(0);
    expect(r.motivos.join(' ')).toMatch(/sin municipio/);
    expect(volcar(db)).toEqual(antes);
  });

  it('el freno de escrituras suma lo que la ingesta ya escribió hoy (UTC)', async () => {
    const db = baseConFixture();
    const hoy = contar(db, 'SELECT sum(filas_escritas) AS n FROM ingestas');
    expect(hoy).toBeGreaterThan(0);
    const detenida = await correr(db, preparar(), { ...UMBRALES, limiteEscriturasDia: 10 });
    expect(detenida.estado).toBe('abortada');
    expect(detenida.motivos.join(' ')).toMatch(/escrituras/);
    expect(contar(db, 'SELECT count(*) AS n FROM entidades')).toBe(0);
    const justo = detenida.filasEstimadas + hoy;
    expect(
      (await correr(db, preparar(), { ...UMBRALES, limiteEscriturasDia: justo - 1 })).estado,
    ).toBe('abortada');
    expect((await correr(db, preparar(), { ...UMBRALES, limiteEscriturasDia: justo })).estado).toBe(
      'asignada',
    );
  });

  it('sin la migración 0003 avisa con claridad y no escribe', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'migr-'));
    try {
      for (const n of ['0001_inicial.sql', '0002_periodos.sql'])
        copyFileSync(join('migrations', n), join(dir, n));
      const db = nuevaBase(dir);
      await expect(correr(db)).rejects.toThrow(/0003/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('una capa guardada con otra huella para el mismo Marco detiene la corrida', async () => {
    const db = baseConFixture();
    db.prepare(
      "INSERT INTO capas_geo (marco, huella, entidades, municipios, cargada_en) VALUES ('prueba', 'otra', 8, 9, 'x')",
    ).run();
    await expect(correr(db)).rejects.toThrow(/huella/);
    expect(contar(db, 'SELECT count(*) AS n FROM entidades')).toBe(0);
  });

  it('un corte tras el catálogo o a mitad de estaciones no deja huérfanos y se reanuda', async () => {
    const limpia = baseConFixture();
    await correr(limpia);
    // 8 estados y 9 municipios: el corte 17 cae justo tras el catálogo; el 20, tras 3 estaciones.
    for (const corte of [17, 20]) {
      const db = baseConFixture();
      const sqlite = baseSqlite(db);
      let hechas = 0;
      const conCorte: BaseGeo = {
        leer: sqlite.leer,
        async escribir(sentencias) {
          for (const s of sentencias) {
            if (hechas === corte) throw new Error('corte simulado');
            db.prepare(s.sql).run(...s.params);
            hechas++;
          }
          return hechas;
        },
      };
      await expect(correr(db, preparar(), UMBRALES, conCorte)).rejects.toThrow(/corte/);
      expect(huerfanas(db), `corte ${corte}`).toBe(0);
      expect(contar(db, 'SELECT count(*) AS n FROM capas_geo')).toBe(0);
      expect(pendientes(db)).toBe(total(db) - (corte - 17));

      const r = await correr(db);
      expect(r.estado).toBe('asignada');
      expect(volcar(db)).toEqual(volcar(limpia));
    }
  });

  it('una estación que cambia de coordenadas entre la lectura y la escritura no se pisa', async () => {
    const db = baseConFixture();
    const sqlite = baseSqlite(db);
    // Otra escritura mueve 1001 justo antes de que llegue el lote calculado con sus coordenadas viejas.
    const conCarrera: BaseGeo = {
      leer: sqlite.leer,
      async escribir(sentencias) {
        db.prepare(
          'UPDATE estaciones SET lat = 25.6866, lon = -100.3161 WHERE place_id = 1001',
        ).run();
        return sqlite.escribir(sentencias);
      },
    };
    await expect(correr(db, preparar(), UMBRALES, conCarrera)).rejects.toThrow(/pendientes/);
    // No quedó con el municipio de sus coordenadas viejas: sigue pendiente y la siguiente corrida la asigna.
    expect(estacion(db, 1001)).toMatchObject({ cve_ent: null, geo_lat: null });
    expect(pendientes(db)).toBe(1);
    await correr(db);
    expect(estacion(db, 1001)).toMatchObject({ cve_ent: '19', cve_mun: '039', geo_lat: 25.6866 });
  });

  it('un Marco nuevo reevalúa todas las estaciones y conserva los slugs publicados', async () => {
    const db = baseConFixture();
    await correr(db);
    const nuevo = [
      ...MUNICIPIOS.map((m) => (m.cvegeo === '09015' ? { ...m, nombre: 'Cuauhtémoc Centro' } : m)),
      { cvegeo: '20500', nombre: 'San Pedro Mixtepec', lon: -95.5, lat: 16.6 },
      { cvegeo: '19999', nombre: 'Monterrey', lon: -99.4, lat: 26.6 },
    ];
    const r = await correr(db, preparar('prueba2', nuevo));
    expect(r).toMatchObject({
      estado: 'asignada',
      pendientes: total(db),
      catalogo: { entidades: 0, municipios: 3 },
    });
    expect(pendientes(db, 'prueba2')).toBe(0);
    expect(contar(db, "SELECT count(*) AS n FROM estaciones WHERE geo_marco = 'prueba2'")).toBe(
      total(db),
    );
    expect(contar(db, 'SELECT count(*) AS n FROM capas_geo')).toBe(2);
    const fila = (cvegeo: string) =>
      db.prepare('SELECT nombre, slug FROM municipios WHERE cvegeo = ?').get(cvegeo);
    expect(fila('09015')).toEqual({ nombre: 'Cuauhtémoc Centro', slug: 'cuauhtemoc' });
    expect(fila('19039')).toEqual({ nombre: 'Monterrey', slug: 'monterrey' });
    expect(fila('19999')).toEqual({ nombre: 'Monterrey', slug: 'monterrey-999' });
    expect(fila('20500')).toEqual({ nombre: 'San Pedro Mixtepec', slug: 'san-pedro-mixtepec-500' });
  });
});

describe('correrGeografia contra D1 por REST', () => {
  const cliente = (f: typeof fetch, maxFilasPorPeticion?: number) =>
    clienteD1({ cuenta: 'cuenta', base: 'base', token: 'secreto', fetch: f, maxFilasPorPeticion });

  it('da el mismo resultado que SQLite, y repetirla solo lee', async () => {
    const limpia = baseConFixture();
    await correr(limpia);
    const db = baseConFixture();
    const falso = d1Falso(db);
    const r = await correr(db, preparar(), UMBRALES, cliente(falso.fetch));
    expect(r.estado).toBe('asignada');
    expect(volcar(db)).toEqual(volcar(limpia));
    const antes = falso.peticiones.length;
    const r2 = await correr(db, preparar(), UMBRALES, cliente(falso.fetch));
    expect(r2).toMatchObject({ estado: 'al-dia', filasEscritas: 0 });
    const lecturas = falso.peticiones.slice(antes).flatMap((p) => p.sentencias);
    expect(lecturas.every((s) => /^\s*SELECT/i.test(s.sql))).toBe(true);
  });

  it('una petición de escritura que falla a la mitad se reanuda en la siguiente corrida', async () => {
    const limpia = baseConFixture();
    await correr(limpia);
    const db = baseConFixture();
    // Peticiones chicas: las primeras son lecturas y la 9 ya es una escritura del catálogo.
    const conFalla = d1Falso(db, { fallarEn: 9 });
    await expect(correr(db, preparar(), UMBRALES, cliente(conFalla.fetch, 10))).rejects.toThrow(
      /D1 rechazó/,
    );
    expect(huerfanas(db)).toBe(0);
    expect(contar(db, 'SELECT count(*) AS n FROM capas_geo')).toBe(0);
    const r = await correr(db, preparar(), UMBRALES, cliente(d1Falso(db).fetch, 10));
    expect(r.estado).toBe('asignada');
    expect(volcar(db)).toEqual(volcar(limpia));
  });

  it('un corte entre las estaciones y capas_geo se reanuda escribiendo solo capas_geo', async () => {
    // Con una fila por petición, capas_geo va sola en la última petición de escritura.
    const sonda = baseConFixture();
    const conteo = d1Falso(sonda);
    await correr(sonda, preparar(), UMBRALES, cliente(conteo.fetch, 1));
    const ultimaEscritura = conteo.peticiones.findLastIndex((x) =>
      x.sentencias.some((s) => /INSERT INTO capas_geo/.test(s.sql)),
    );
    expect(conteo.peticiones[ultimaEscritura]!.sentencias).toHaveLength(1);

    const db = baseConFixture();
    await expect(
      correr(
        db,
        preparar(),
        UMBRALES,
        cliente(d1Falso(db, { fallarEn: ultimaEscritura + 1 }).fetch, 1),
      ),
    ).rejects.toThrow(/D1 rechazó/);
    expect(pendientes(db)).toBe(0);
    expect(contar(db, 'SELECT count(*) AS n FROM capas_geo')).toBe(0);
    expect(huerfanas(db)).toBe(0);
    const r = await correr(db, preparar(), UMBRALES, cliente(d1Falso(db).fetch));
    expect(r).toMatchObject({
      estado: 'asignada',
      pendientes: 0,
      catalogo: { entidades: 0, municipios: 0 },
      filasEstimadas: 1,
    });
    expect(volcar(db)).toEqual(volcar(sonda));
  });

  it('por D1, un lote que mezcla coordenadas útiles y que no sirven conserva y reasigna bien', async () => {
    const db = baseConFixture();
    await correr(db);
    db.prepare('UPDATE estaciones SET lat = NULL, lon = NULL WHERE place_id = 1002').run();
    db.prepare('UPDATE estaciones SET lat = 0, lon = 0 WHERE place_id = 1003').run();
    db.prepare('UPDATE estaciones SET lat = 19.0414, lon = -98.2063 WHERE place_id = 1001').run();
    const r = await correr(
      db,
      preparar(),
      { ...UMBRALES, maxSinMunicipioPct: 70 },
      cliente(d1Falso(db).fetch),
    );
    expect(r).toMatchObject({ estado: 'asignada', pendientes: 3, sinCoordenadas: 2, dentro: 1 });
    expect(estacion(db, 1001)).toMatchObject({ cve_ent: '21', cve_mun: '114' });
    expect(estacion(db, 1002)).toMatchObject({ cve_ent: '19', cve_mun: '039', geo_lat: null });
    expect(estacion(db, 1003)).toMatchObject({ cve_ent: '14', cve_mun: '039', geo_lat: 0 });
    expect(pendientes(db)).toBe(0);
  });

  it('reenviar el mismo lote de estaciones no escribe nada', async () => {
    const db = baseConFixture();
    const falso = d1Falso(db);
    await correr(db, preparar(), UMBRALES, cliente(falso.fetch));
    const lotes = falso.peticiones
      .flatMap((x) => x.sentencias)
      .filter((s) => /UPDATE estaciones/.test(s.sql));
    expect(lotes.length).toBeGreaterThan(0);
    const reescritas = lotes.reduce(
      (n, s) => n + Number(db.prepare(s.sql).run(...s.params).changes),
      0,
    );
    expect(reescritas).toBe(0);
  });

  it('muchas estaciones cruzan páginas de lectura y lotes de 100 parámetros', async () => {
    const db = baseConFixture();
    const insertar = db.prepare(
      "INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, alta, actualizada) VALUES (?, ?, 'X', ?, ?, '2026-12-16', '2026-12-16')",
    );
    for (let i = 0; i < 40; i++) insertar.run(3000 + i, `PL/${3000 + i}`, 19.4 + i * 0.001, -99.13);
    const falso = d1Falso(db);
    const r = await correr(db, preparar(), UMBRALES, cliente(falso.fetch), 7);
    expect(r).toMatchObject({ estado: 'asignada', pendientes: total(db) });
    expect(
      contar(db, "SELECT count(*) AS n FROM estaciones WHERE place_id >= 3000 AND cve_mun = '015'"),
    ).toBe(40);
    const lecturas = falso.peticiones
      .flatMap((x) => x.sentencias)
      .filter((s) => /FROM estaciones\s+WHERE NOT/.test(s.sql));
    expect(lecturas.length).toBeGreaterThan(total(db) / 7);
    const updates = falso.peticiones
      .flatMap((x) => x.sentencias)
      .filter((s) => /UPDATE estaciones/.test(s.sql));
    // 8 parámetros por estación: 12 por sentencia (96 parámetros), nunca sueltas.
    expect(updates.length).toBe(Math.ceil(total(db) / 12));
    expect(Math.max(...updates.map((s) => s.params.length))).toBe(96);
    expect(pendientes(db)).toBe(0);
  });
});

describe('ingesta y geografía en días seguidos', () => {
  const ingerir = (db: DatabaseSync, fecha: string, precios: string, ubicaciones: string) =>
    correrIngesta({
      db,
      preciosXml: precios,
      ubicacionesXml: ubicaciones,
      fechaCne: fecha,
      umbrales: UMBRALES_INGESTA,
      ahora: new Date(`${fecha}T00:30:00Z`),
    });

  it('la ingesta no toca el municipio y una estación movida en places queda pendiente sola', async () => {
    const db = nuevaBase();
    expect(ingerir(db, '2026-12-15', PRECIOS, UBICACIONES).estado).toBe('cargada');
    await correr(db);
    const antes = volcar(db);

    // Día 2: cambia un precio, las ubicaciones son las mismas.
    expect(ingerir(db, '2026-12-16', PRECIOS.replace('22.95', '22.49'), UBICACIONES).estado).toBe(
      'cargada',
    );
    expect(volcar(db)).toEqual(antes);
    expect((await correr(db)).estado).toBe('al-dia');

    // Día 3: la CNE mueve 1001 a Puebla.
    const movida = UBICACIONES.replace(
      /(<place place_id="1001">[\s\S]*?<x>)-99\.1332(<\/x>\s*<y>)19\.4326/,
      '$1-98.2063$219.0414',
    );
    expect(movida).not.toBe(UBICACIONES);
    expect(ingerir(db, '2026-12-17', PRECIOS.replace('22.95', '23.10'), movida).estado).toBe(
      'cargada',
    );
    expect(pendientes(db)).toBe(1);
    const r = await correr(db);
    expect(r).toMatchObject({ estado: 'asignada', pendientes: 1, filasEstimadas: 1 });
    expect(estacion(db, 1001)).toMatchObject({ cve_ent: '21', cve_mun: '114' });
  });
});
