// T-013 (RF-004, RF-005, RN-03, RN-05): consultas de las páginas de datos. Leen solo las vistas
// `estaciones_publicas` y `estaciones_ubicacion`, precios, periodos y el catálogo geográfico.
// Razones sociales inventadas.
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import {
  CONSULTAS_SITIO,
  leerEntidades,
  completarFicha,
  leerEstacionFicha,
  leerEstado,
  leerFechaDato,
  leerFicha,
  leerMunicipio,
} from '../../src/lib/datos/consultas';
import parametros from '../../config/parametros.json';
import { d1Binding } from './apoyo/d1-binding';

interface Est {
  id: number;
  permiso: string;
  ent: string;
  mun: string;
  lat: number | null;
  lon: number | null;
  regular?: number;
  premium?: number;
  diesel?: number;
  baja?: string;
  calle?: string;
  /** Banderas del precio regular (o de la estación si es FUERA_DE_MEXICO o SIN_COORDENADAS). */
  banderas?: string;
  /** Productos ausentes: precio vigente con `ausente_desde` en esa fecha (el `desde` es 2026-12-15). */
  ausentes?: Partial<Record<'regular' | 'premium' | 'diesel', string>>;
}

const ESTACIONES: Est[] = [
  {
    id: 1,
    permiso: 'PL/1/EXP/ES/2015',
    ent: '01',
    mun: '001',
    lat: 21.88,
    lon: -102.29,
    regular: 2399,
    premium: 2919,
    diesel: 2749,
    calle: 'ALEJANDRO DE LA CRUZ',
  },
  {
    id: 2,
    permiso: 'PL/2/EXP/ES/2015',
    ent: '01',
    mun: '001',
    lat: 21.881,
    lon: -102.291,
    regular: 2349,
    calle: 'MADERO',
  },
  {
    id: 3,
    permiso: 'PL/3/EXP/ES/2015',
    ent: '01',
    mun: '001',
    lat: 21.9,
    lon: -102.3,
    regular: 2399,
  },
  {
    id: 4,
    permiso: 'PL/4/EXP/ES/2015',
    ent: '01',
    mun: '005',
    lat: 21.95,
    lon: -102.34,
    regular: 2450,
  },
  {
    id: 5,
    permiso: 'PL/5/EXP/ES/2015',
    ent: '01',
    mun: '001',
    lat: 21.8805,
    lon: -102.2905,
    regular: 2000,
    baja: '2026-12-10',
  },
  {
    id: 6,
    permiso: 'PL/6/EXP/ES/2015',
    ent: '14',
    mun: '039',
    lat: 20.67,
    lon: -103.35,
    regular: 2500,
  },
  {
    id: 7,
    permiso: 'PL/7/EXP/ES/2015',
    ent: '01',
    mun: '005',
    lat: 21.96,
    lon: -102.35,
    regular: 2600,
    baja: '2026-11-01',
  },
  {
    id: 8,
    permiso: 'PL/7/EXP/ES/2015',
    ent: '01',
    mun: '005',
    lat: 21.96,
    lon: -102.35,
    regular: 2410,
  },
  // Dos activas con el mismo permiso: gana la de menor place_id aunque se inserte después.
  { id: 10, permiso: 'PL/9/EXP/ES/2015', ent: '14', mun: '039', lat: 20.0, lon: -103.0 },
  { id: 9, permiso: 'PL/9/EXP/ES/2015', ent: '14', mun: '039', lat: 20.0, lon: -103.0 },
  // Rural: su única vecina (la 6) está a unos 31 km; la caja tiene que crecer para hallarla.
  {
    id: 11,
    permiso: 'PL/11/EXP/ES/2015',
    ent: '14',
    mun: '039',
    lat: 20.95,
    lon: -103.35,
    regular: 2550,
  },
  // Precio de captura (1 centavo): se muestra con su aviso pero no cuenta en promedios ni rankings.
  {
    id: 12,
    permiso: 'PL/12/EXP/ES/2015',
    ent: '01',
    mun: '001',
    lat: 21.93,
    lon: -102.31,
    regular: 1,
    banderas: 'FUERA_DE_RANGO',
  },
  // Premium que dejó de venir: no es vigente.
  {
    id: 13,
    permiso: 'PL/13/EXP/ES/2015',
    ent: '01',
    mun: '005',
    lat: 22.3,
    lon: -102.6,
    regular: 2470,
    premium: 1000,
    ausentes: { premium: '2026-12-16' },
  },
  // En (0, 0): sin cercanas, aunque haya otras en el mismo punto.
  {
    id: 14,
    permiso: 'PL/14/EXP/ES/2015',
    ent: '14',
    mun: '039',
    lat: 0,
    lon: 0,
    regular: 2500,
    banderas: 'FUERA_DE_MEXICO',
  },
  {
    id: 15,
    permiso: 'PL/15/EXP/ES/2015',
    ent: '14',
    mun: '039',
    lat: 0,
    lon: 0,
    regular: 2500,
    banderas: 'FUERA_DE_MEXICO',
  },
  // Oaxaca: cinco en las esquinas de la caja de 5 km (a unos 6.9 km) y una a 5.5 km al norte, fuera
  // de la caja; la de 5.5 km es la más cercana y tiene que salir primero.
  {
    id: 20,
    permiso: 'PL/20/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 17.0,
    lon: -96.7,
    regular: 2400,
  },
  {
    id: 21,
    permiso: 'PL/21/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 17.044,
    lon: -96.654,
    regular: 2400,
    // Diésel que dejó de venir: en la lista sale sin precio.
    diesel: 2700,
    ausentes: { diesel: '2026-12-17' },
  },
  {
    id: 22,
    permiso: 'PL/22/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 17.044,
    lon: -96.746,
    regular: 2400,
  },
  {
    id: 23,
    permiso: 'PL/23/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 16.956,
    lon: -96.654,
    regular: 2400,
  },
  {
    id: 24,
    permiso: 'PL/24/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 16.956,
    lon: -96.746,
    regular: 2400,
  },
  {
    id: 25,
    permiso: 'PL/25/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 17.0435,
    lon: -96.6545,
    regular: 2400,
  },
  {
    id: 26,
    permiso: 'PL/26/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 17.0494,
    lon: -96.7,
    regular: 2400,
  },
  // A 1 km de la 20: regular ausente (1500, más barata que todas) y premium ausente el mismo día que
  // empezó (corrección del mismo día, skill datos-cne regla 7); el diésel sí es vigente.
  {
    id: 30,
    permiso: 'PL/30/EXP/ES/2015',
    ent: '20',
    mun: '067',
    lat: 17.0,
    lon: -96.69,
    regular: 1500,
    premium: 2900,
    diesel: 2600,
    ausentes: { regular: '2026-12-18', premium: '2026-12-15' },
  },
  // Sin precios vigentes y con historial largo: 91 periodos de regular y uno de diésel.
  { id: 31, permiso: 'PL/31/EXP/ES/2015', ent: '14', mun: '039', lat: 21.5, lon: -104.9 },
  // Sin coordenadas.
  {
    id: 32,
    permiso: 'PL/32/EXP/ES/2015',
    ent: '14',
    mun: '039',
    lat: null,
    lon: null,
    regular: 2500,
    banderas: 'SIN_COORDENADAS',
  },
];

function poblar(db: DatabaseSync) {
  db.exec(`
    INSERT INTO entidades VALUES ('01', 'Aguascalientes', 'aguascalientes'), ('14', 'Jalisco', 'jalisco'), ('20', 'Oaxaca', 'oaxaca');
    INSERT INTO municipios VALUES
      ('01001', '01', '001', 'Aguascalientes', 'aguascalientes'),
      ('01005', '01', '005', 'Jesús María', 'jesus-maria'),
      ('14039', '14', '039', 'Guadalajara', 'guadalajara'),
      ('20067', '20', '067', 'Oaxaca de Juárez', 'oaxaca-de-juarez');
  `);
  const est = db.prepare(
    `INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada, baja, banderas)
     VALUES (?, ?, 'EMPRESA INVENTADA SA DE CV', ?, ?, ?, ?, '2026-12-01', '2026-12-16', ?, ?)`,
  );
  const precio = db.prepare(
    `INSERT INTO precios_actuales (place_id, producto, centavos, desde, banderas, ausente_desde)
     VALUES (?, ?, ?, '2026-12-15', ?, ?)`,
  );
  const dir = db.prepare(
    `INSERT INTO direcciones (place_id, edicion, eval_lat, eval_lon, eval_baja, eval_mun, distancia,
       tipo_vial, calle, numero, tipo_asent, colonia, cp)
     VALUES (?, 'denue-2026-05-v4', ?, ?, 0, ?, 10, 'AVENIDA', ?, '621', 'COLONIA', 'CENTRO', '20000')`,
  );
  for (const e of ESTACIONES) {
    const deEstacion = /FUERA_DE_MEXICO|SIN_COORDENADAS/.test(e.banderas ?? '');
    est.run(
      e.id,
      e.permiso,
      e.lat,
      e.lon,
      e.ent,
      e.mun,
      e.baja ?? null,
      deEstacion ? e.banderas! : '',
    );
    for (const p of ['regular', 'premium', 'diesel'] as const)
      if (e[p] !== undefined)
        precio.run(
          e.id,
          p,
          e[p]!,
          p === 'regular' && !deEstacion ? (e.banderas ?? '') : '',
          e.ausentes?.[p] ?? null,
        );
    if (e.calle) dir.run(e.id, e.lat, e.lon, e.ent + e.mun, e.calle);
  }
  db.exec(`
    INSERT INTO periodos_precio VALUES
      (1, 'regular', '2026-12-01', '2026-12-10', 2450),
      (1, 'regular', '2026-12-10', '2026-12-15', 2420),
      -- Huérfano de una corrida cortada: termina después del inicio del vigente y se descarta.
      (1, 'premium', '2026-12-12', '2026-12-20', 2950);
  `);
  // 91 periodos diarios de regular y uno de diésel para la 31: el tope es por producto.
  const periodo = db.prepare('INSERT INTO periodos_precio VALUES (31, ?, ?, ?, ?)');
  const dia = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString().slice(0, 10);
  for (let i = 0; i < 91; i++) periodo.run('regular', dia(i), dia(i + 1), 2300 + i);
  periodo.run('diesel', dia(0), dia(1), 2600);
}

describe('consultas del sitio', () => {
  let db: DatabaseSync;
  let d1: ReturnType<typeof d1Binding>;
  beforeEach(() => {
    db = abrirSqlite(':memory:');
    aplicarMigraciones(db, 'migrations');
    poblar(db);
    d1 = d1Binding(db);
  });

  it('entidades del inicio, por nombre', async () => {
    const e = await leerEntidades(d1 as never);
    expect(e.length).toBeGreaterThan(0);
    expect(e.map((x) => x.nombre)).toEqual(
      [...e.map((x) => x.nombre)].sort((a, b) => a.localeCompare(b)),
    );
    expect(e[0]).toHaveProperty('slug');
  });

  it('fecha del dato: el último día cargado; sin-cambio es el archivo de ayer y no cuenta', async () => {
    expect(await leerFechaDato(d1 as never)).toBeNull();
    const ins = db.prepare(
      `INSERT INTO ingestas (fecha_cne, sha256_precios, sha256_ubicaciones, estado, estaciones, precios, cambios, en_cuarentena, creada)
       VALUES (?, 'a', 'b', ?, 1, 1, 0, 0, '2026-12-20T00:00:00Z')`,
    );
    ins.run('2026-12-20', 'cargada');
    ins.run('2026-12-21', 'sin-cambio');
    ins.run('2026-12-22', 'abortada');
    expect(await leerFechaDato(d1 as never)).toBe('2026-12-20');
  });

  it('la ficha se decide con una sola lectura: estación y catálogo, antes de lo demás', async () => {
    const base = (await leerEstacionFicha(d1 as never, 'pl-1-exp-es-2015'))!;
    expect(d1.consultas).toHaveLength(1);
    expect(base.estacion.place_id).toBe(1);
    expect(base.municipio?.slug).toBe('aguascalientes');
    expect(await leerEstacionFicha(d1 as never, 'pl-999-exp-es-1999')).toBeNull();
    const completa = await completarFicha(d1 as never, base);
    expect(completa).toEqual(await leerFicha(d1 as never, 'pl-1-exp-es-2015'));
  });

  it('la fecha del dato se lee con la consulta del catálogo, cuyo plan se revisa', async () => {
    await leerFechaDato(d1 as never);
    expect(d1.consultas).toEqual([CONSULTAS_SITIO.fechaDato]);
  });

  describe('leerFicha', () => {
    it('trae estación, catálogo, precios, promedios y posición', async () => {
      const f = (await leerFicha(d1 as never, 'pl-1-exp-es-2015'))!;
      expect(f.estacion.place_id).toBe(1);
      expect(f.estacion.calle).toBe('ALEJANDRO DE LA CRUZ');
      expect(f.estado).toEqual({ cve: '01', nombre: 'Aguascalientes', slug: 'aguascalientes' });
      expect(f.municipio).toEqual({ cve: '001', nombre: 'Aguascalientes', slug: 'aguascalientes' });
      expect(f.precios.map((p) => [p.producto, p.centavos])).toEqual([
        ['diesel', 2749],
        ['premium', 2919],
        ['regular', 2399],
      ]);
      // Sin la dada de baja (2000): (2399 + 2349 + 2399) / 3.
      expect(f.promedios.municipio.regular).toBe(2382);
      // Cuántas estaciones entran al promedio (el semáforo pide un mínimo, SEMAFORO_MIN_ESTACIONES).
      expect(f.promedios.municipioN.regular).toBe(3);
      // Estado: 2399, 2349, 2399, 2450, 2410 y 2470 (la 7 está de baja, la 12 es FUERA_DE_RANGO
      // y Jalisco no cuenta): 14,477 / 6.
      expect(f.promedios.estado.regular).toBe(2413);
      // Una más barata (2349); el empate con la 3 comparte lugar.
      expect(f.posicion).toEqual({ lugar: 2, total: 3 });
    });

    it('cercanas: sin ella misma ni las de baja, ordenadas por distancia y con metros', async () => {
      const f = (await leerFicha(d1 as never, 'pl-1-exp-es-2015'))!;
      expect(f.cercanas.map((c) => c.place_id)).toEqual([2, 3, 12, 4, 8]);
      expect(f.cercanas[2]!.regular_banderas).toBe('FUERA_DE_RANGO');
      expect(f.cercanas[0]!.municipio_slug).toBe('aguascalientes');
      expect(f.cercanas[3]!.municipio_slug).toBe('jesus-maria');
      expect(f.cercanas[0]!.distancia_m).toBeGreaterThan(130);
      expect(f.cercanas[0]!.distancia_m).toBeLessThan(170);
      expect(f.cercanas[0]!.regular).toBe(2349);
    });

    it('historial de periodos, del más reciente al más antiguo', async () => {
      const f = (await leerFicha(d1 as never, 'pl-1-exp-es-2015'))!;
      expect(f.historial.map((h) => [h.producto, h.desde])).toEqual([
        ['regular', '2026-12-10'],
        ['regular', '2026-12-01'],
      ]);
    });

    it('permiso repetido: la activa gana aunque la de baja tenga place_id menor', async () => {
      const f = (await leerFicha(d1 as never, 'pl-7-exp-es-2015'))!;
      expect(f.estacion.place_id).toBe(8);
    });

    it('FUERA_DE_RANGO no cuenta en promedio ni posición; un producto ausente no es vigente', async () => {
      const f = (await leerFicha(d1 as never, 'pl-1-exp-es-2015'))!;
      expect(f.promedios.municipio.regular).toBe(2382);
      expect(f.posicion).toEqual({ lugar: 2, total: 3 });
      // La premium de la 13 está ausente: el promedio estatal de premium es solo la de la 1.
      expect(f.promedios.estado.premium).toBe(2919);
      const ausente = (await leerFicha(d1 as never, 'pl-13-exp-es-2015'))!;
      expect(ausente.precios.map((p) => p.producto)).toEqual(['regular']);
      const rara = (await leerFicha(d1 as never, 'pl-12-exp-es-2015'))!;
      expect(rara.precios[0]).toMatchObject({ centavos: 1, banderas: 'FUERA_DE_RANGO' });
      expect(rara.posicion).toBeNull();
    });

    it('una estación con el punto viejo (SIN_UBICACION) no sale entre las cercanas (RF-003)', async () => {
      db.exec("UPDATE estaciones SET banderas = 'SIN_UBICACION' WHERE place_id = 2");
      const f = (await leerFicha(d1 as never, 'pl-1-exp-es-2015'))!;
      expect(f.cercanas.map((c) => c.place_id)).not.toContain(2);
      expect(f.cercanas[0]!.place_id).toBe(3);
    });

    it('en (0, 0) o sin coordenadas no hay cercanas', async () => {
      expect((await leerFicha(d1 as never, 'pl-14-exp-es-2015'))!.cercanas).toEqual([]);
      expect((await leerFicha(d1 as never, 'pl-32-exp-es-2015'))!.cercanas).toEqual([]);
    });

    it('la caja de 5 km solo vale dentro de 5 km: la de 5.5 km gana a las de esquina', async () => {
      const f = (await leerFicha(d1 as never, 'pl-20-exp-es-2015'))!;
      // La 30 (a 1 km) es la única dentro de 5 km; la caja crece y la 26 va antes que las esquinas.
      expect(f.cercanas.slice(0, 2).map((c) => c.place_id)).toEqual([30, 26]);
      expect(f.cercanas.map((c) => c.distancia_m)).toEqual(
        [...f.cercanas.map((c) => c.distancia_m)].sort((a, b) => a - b),
      );
    });

    it('una cercana con la regular ausente sale sin precio', async () => {
      const f = (await leerFicha(d1 as never, 'pl-20-exp-es-2015'))!;
      expect(f.cercanas[0]).toMatchObject({ place_id: 30, regular: null });
    });

    it('historial: el tramo de un producto ausente cuenta; uno retirado el mismo día no', async () => {
      const f = (await leerFicha(d1 as never, 'pl-30-exp-es-2015'))!;
      expect(f.precios.map((p) => p.producto)).toEqual(['diesel']);
      expect(f.historial).toEqual([
        { producto: 'regular', desde: '2026-12-15', hasta: '2026-12-18', centavos: 1500 },
      ]);
    });

    it('historial: el tope de periodos es por producto', async () => {
      const f = (await leerFicha(d1 as never, 'pl-31-exp-es-2015'))!;
      const regular = f.historial.filter((h) => h.producto === 'regular');
      expect(regular).toHaveLength(parametros.HISTORIAL_PERIODOS_POR_PRODUCTO);
      expect(regular[0]!.desde).toBe('2026-04-01');
      expect(f.historial.filter((h) => h.producto === 'diesel')).toHaveLength(1);
    });

    it('permiso repetido entre dos activas: gana la de menor place_id', async () => {
      const f = (await leerFicha(d1 as never, 'pl-9-exp-es-2015'))!;
      expect(f.estacion.place_id).toBe(9);
    });

    it('ficha rural: la caja crece hasta hallar vecinas y no pasa del máximo', async () => {
      const f = (await leerFicha(d1 as never, 'pl-11-exp-es-2015'))!;
      expect(f.cercanas.map((c) => c.place_id)).toEqual([6]);
      expect(f.cercanas[0]!.distancia_m).toBeGreaterThan(30000);
      expect(f.cercanas[0]!.distancia_m).toBeLessThan(33000);
    });

    it('acepta el segmento en mayúsculas', async () => {
      expect((await leerFicha(d1 as never, 'PL-1-EXP-ES-2015'))?.estacion.place_id).toBe(1);
    });

    it('una estación de baja se devuelve marcada, para que la página redirija', async () => {
      const f = (await leerFicha(d1 as never, 'pl-5-exp-es-2015'))!;
      expect(f.estacion.baja).toBe('2026-12-10');
    });

    it('permiso desconocido: null', async () => {
      expect(await leerFicha(d1 as never, 'pl-999-exp-es-2015')).toBeNull();
    });
  });

  describe('leerMunicipio', () => {
    it('lista las activas con su regular, de la más barata a la más cara', async () => {
      const m = (await leerMunicipio(d1 as never, 'aguascalientes', 'aguascalientes'))!;
      expect(m.estado.nombre).toBe('Aguascalientes');
      expect(m.municipio.nombre).toBe('Aguascalientes');
      expect(m.estaciones.map((e) => [e.place_id, e.regular])).toEqual([
        [2, 2349],
        [1, 2399],
        [3, 2399],
        [12, 1],
      ]);
      expect(m.estaciones[3]!.regular_banderas).toBe('FUERA_DE_RANGO');
    });

    it('un producto ausente sale sin precio y no ordena primero', async () => {
      const m = (await leerMunicipio(d1 as never, 'oaxaca', 'oaxaca-de-juarez'))!;
      const ultima = m.estaciones.at(-1)!;
      expect(ultima).toMatchObject({ place_id: 30, regular: null, premium: null, diesel: 2600 });
      expect(m.estaciones[0]!.regular).toBe(2400);
      expect(m.estaciones.find((e) => e.place_id === 21)).toMatchObject({ diesel: null });
    });

    it('slug desconocido o de otro estado: null', async () => {
      expect(await leerMunicipio(d1 as never, 'aguascalientes', 'guadalajara')).toBeNull();
      expect(await leerMunicipio(d1 as never, 'nada', 'aguascalientes')).toBeNull();
    });
  });

  describe('leerEstado', () => {
    it('municipios con estaciones activas, su conteo y la regular más barata', async () => {
      const e = (await leerEstado(d1 as never, 'aguascalientes'))!;
      expect(e.estado.nombre).toBe('Aguascalientes');
      // El mismo promedio estatal que la ficha (RF-005): 14,477 / 6.
      expect(e.promedio.regular).toBe(2413);
      expect(e.municipios).toEqual([
        {
          cve: '001',
          nombre: 'Aguascalientes',
          slug: 'aguascalientes',
          // La 12 cuenta como estación, pero su precio FUERA_DE_RANGO no es el mínimo.
          estaciones: 4,
          regular_min: 2349,
          regular_banderas: '',
          estacion_banderas: '',
        },
        {
          cve: '005',
          nombre: 'Jesús María',
          slug: 'jesus-maria',
          estaciones: 3,
          regular_min: 2410,
          regular_banderas: '',
          estacion_banderas: '',
        },
      ]);
    });

    it('el mínimo trae las banderas de su propia estación, para poder avisar (RF-003, RN-02)', async () => {
      // La 2 es la más barata de Aguascalientes; la 1 lleva otra bandera que no debe colarse.
      db.exec(`
          UPDATE precios_actuales SET banderas = 'SALTO_BRUSCO' WHERE place_id = 2 AND producto = 'regular';
          UPDATE estaciones SET banderas = 'PREMIUM_MENOR_REGULAR' WHERE place_id = 2;
          UPDATE precios_actuales SET banderas = 'SOBRE_TOPE' WHERE place_id = 1 AND producto = 'regular';`);
      const e = (await leerEstado(d1 as never, 'aguascalientes'))!;
      expect(e.municipios[0]).toMatchObject({
        regular_min: 2349,
        regular_banderas: 'SALTO_BRUSCO',
        estacion_banderas: 'PREMIUM_MENOR_REGULAR',
      });
      expect(e.municipios[1]).toMatchObject({ regular_banderas: '', estacion_banderas: '' });
      // Sin ninguna regular válida no hay mínimo ni banderas de una estación cualquiera.
      db.exec(
        `UPDATE precios_actuales SET banderas = 'FUERA_DE_RANGO' WHERE producto = 'regular';`,
      );
      const sin = (await leerEstado(d1 as never, 'aguascalientes'))!;
      expect(sin.municipios[0]).toMatchObject({
        regular_min: null,
        regular_banderas: null,
        estacion_banderas: null,
      });
    });

    it('una regular ausente no es el mínimo del municipio', async () => {
      const e = (await leerEstado(d1 as never, 'oaxaca'))!;
      expect(e.municipios[0]).toMatchObject({ slug: 'oaxaca-de-juarez', regular_min: 2400 });
    });

    it('slug desconocido: null', async () => {
      expect(await leerEstado(d1 as never, 'nada')).toBeNull();
    });
  });

  it('ninguna consulta del sitio recorre estaciones entera; los agregados no leen direcciones', () => {
    for (const [nombre, sql] of Object.entries(CONSULTAS_SITIO)) {
      const plan = (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[])
        .map((f) => f.detail)
        .join(' | ');
      // Ninguna tabla se recorre entera; solo se permite recorrer subconsultas ya filtradas. La
      // excepción es ingestas para la fecha del dato: una fila por día (unas 365 al año).
      // `medianas` recorre además las dos listas que recibe (json_each), de claves y de combustibles:
      // no son tablas. Las de marcas recorren así su lista de permisos.
      const permitido =
        nombre === 'fechaDato'
          ? /SCAN (?!\(subquery|ingestas\b)/
          : nombre === 'medianas'
            ? /SCAN (?!\(subquery|[cq] VIRTUAL TABLE)/
            : nombre === 'estacionesMarca' || nombre === 'promedioMarcas'
              ? /SCAN (?!\(subquery|j VIRTUAL TABLE)/
              : /SCAN (?!\(subquery)/;
      expect(plan, nombre).not.toMatch(permitido);
      if (/^(promedio|posicion|municipiosEstado)/.test(nombre))
        expect(plan, nombre).not.toMatch(/direcciones|SEARCH d\b/);
    }
  });

  it('ninguna consulta lee la tabla estaciones ni la razón social (RN-03)', async () => {
    await leerFicha(d1 as never, 'pl-1-exp-es-2015');
    await leerMunicipio(d1 as never, 'aguascalientes', 'aguascalientes');
    await leerEstado(d1 as never, 'aguascalientes');
    expect(d1.consultas.length).toBeGreaterThan(0);
    for (const sql of d1.consultas) {
      expect(sql).not.toMatch(/razon_social/i);
      expect(sql).not.toMatch(/\bestaciones\b(?!_publicas)/i);
    }
  });
});
