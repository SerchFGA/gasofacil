// T-013 (RF-004, RF-005, RN-03, RN-05): consultas de las páginas de datos. Leen solo la vista
// `estaciones_publicas`, precios, periodos y el catálogo geográfico. Razones sociales inventadas.
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { leerEstado, leerFicha, leerMunicipio } from '../../src/lib/datos/consultas';
import { d1Binding } from './apoyo/d1-binding';

interface Est {
  id: number;
  permiso: string;
  ent: string;
  mun: string;
  lat: number;
  lon: number;
  regular?: number;
  premium?: number;
  diesel?: number;
  baja?: string;
  calle?: string;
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
];

function poblar(db: DatabaseSync) {
  db.exec(`
    INSERT INTO entidades VALUES ('01', 'Aguascalientes', 'aguascalientes'), ('14', 'Jalisco', 'jalisco');
    INSERT INTO municipios VALUES
      ('01001', '01', '001', 'Aguascalientes', 'aguascalientes'),
      ('01005', '01', '005', 'Jesús María', 'jesus-maria'),
      ('14039', '14', '039', 'Guadalajara', 'guadalajara');
  `);
  const est = db.prepare(
    `INSERT INTO estaciones (place_id, permiso, razon_social, lat, lon, cve_ent, cve_mun, alta, actualizada, baja)
     VALUES (?, ?, 'EMPRESA INVENTADA SA DE CV', ?, ?, ?, ?, '2026-12-01', '2026-12-16', ?)`,
  );
  const precio = db.prepare(
    `INSERT INTO precios_actuales (place_id, producto, centavos, desde) VALUES (?, ?, ?, '2026-12-15')`,
  );
  const dir = db.prepare(
    `INSERT INTO direcciones (place_id, edicion, eval_lat, eval_lon, eval_baja, eval_mun, distancia,
       tipo_vial, calle, numero, tipo_asent, colonia, cp)
     VALUES (?, 'denue-2026-05-v4', ?, ?, 0, ?, 10, 'AVENIDA', ?, '621', 'COLONIA', 'CENTRO', '20000')`,
  );
  for (const e of ESTACIONES) {
    est.run(e.id, e.permiso, e.lat, e.lon, e.ent, e.mun, e.baja ?? null);
    for (const p of ['regular', 'premium', 'diesel'] as const)
      if (e[p] !== undefined) precio.run(e.id, p, e[p]!);
    if (e.calle) dir.run(e.id, e.lat, e.lon, e.ent + e.mun, e.calle);
  }
  db.exec(`
    INSERT INTO periodos_precio VALUES
      (1, 'regular', '2026-12-01', '2026-12-10', 2450),
      (1, 'regular', '2026-12-10', '2026-12-15', 2420);
  `);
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
      // Estado: 2399, 2349, 2399, 2450 y 2410 (la 7 está de baja; Jalisco no cuenta).
      expect(f.promedios.estado.regular).toBe(2401);
      // Una más barata (2349); el empate con la 3 comparte lugar.
      expect(f.posicion).toEqual({ lugar: 2, total: 3 });
    });

    it('cercanas: sin ella misma ni las de baja, ordenadas por distancia y con metros', async () => {
      const f = (await leerFicha(d1 as never, 'pl-1-exp-es-2015'))!;
      expect(f.cercanas.map((c) => c.place_id)).toEqual([2, 3, 4, 8]);
      expect(f.cercanas[0]!.distancia_m).toBeGreaterThan(130);
      expect(f.cercanas[0]!.distancia_m).toBeLessThan(170);
      expect(f.cercanas[0]!.regular).toBe(2349);
    });

    it('historial de periodos, del más reciente al más antiguo', async () => {
      const f = (await leerFicha(d1 as never, 'pl-1-exp-es-2015'))!;
      expect(f.historial.map((h) => h.desde)).toEqual(['2026-12-10', '2026-12-01']);
    });

    it('permiso repetido: la activa gana aunque la de baja tenga place_id menor', async () => {
      const f = (await leerFicha(d1 as never, 'pl-7-exp-es-2015'))!;
      expect(f.estacion.place_id).toBe(8);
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
      ]);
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
      expect(e.municipios).toEqual([
        {
          cve: '001',
          nombre: 'Aguascalientes',
          slug: 'aguascalientes',
          estaciones: 3,
          regular_min: 2349,
        },
        {
          cve: '005',
          nombre: 'Jesús María',
          slug: 'jesus-maria',
          estaciones: 2,
          regular_min: 2410,
        },
      ]);
    });

    it('slug desconocido: null', async () => {
      expect(await leerEstado(d1 as never, 'nada')).toBeNull();
    });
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
