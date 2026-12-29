// T-010 (RF-009, RN-03, RN-05): índice de sitemaps, sus partes y las cabeceras de cada página.
// Datos inventados (tests/fixtures/sitio/semilla.sql).
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import parametros from '../../config/parametros.json';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { leerFichasSitemap, leerGeografiaSitemap } from '../../src/lib/datos/sitemaps';
import { cabecerasDe, politicaPermisos } from '../../src/lib/seo/cabeceras';
import { indiceSitemaps, urlset } from '../../src/lib/seo/sitemaps';
import { d1Binding } from './apoyo/d1-binding';

let db: DatabaseSync;
let d1: ReturnType<typeof d1Binding>;
beforeEach(() => {
  db = abrirSqlite(':memory:');
  aplicarMigraciones(db, 'migrations');
  db.exec(readFileSync('tests/fixtures/sitio/semilla.sql', 'utf8'));
  d1 = d1Binding(db);
});

describe('XML', () => {
  it('lleva direcciones absolutas, escapa y solo pone la fecha si la hay', () => {
    const xml = urlset(
      [{ ruta: '/a&b/', cambio: '2026-12-20' }, { ruta: '/cerca/' }],
      'https://x.mx',
    );
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns=/);
    expect(xml).toContain(
      '<url><loc>https://x.mx/a&amp;b/</loc><lastmod>2026-12-20</lastmod></url>',
    );
    expect(xml).toContain('<url><loc>https://x.mx/cerca/</loc></url>');
  });

  it('el índice trae las estáticas, la geografía y un archivo por estado publicado', () => {
    const xml = indiceSitemaps(['02', '14'], 'https://x.mx');
    expect([...xml.matchAll(/<loc>([^<]+)</g)].map((m) => m[1])).toEqual([
      'https://x.mx/sitemap-estaticas.xml',
      'https://x.mx/sitemap-geografia.xml',
      'https://x.mx/sitemap-estaciones-02.xml',
      'https://x.mx/sitemap-estaciones-14.xml',
    ]);
  });

  it('los estados publicados son claves del INEGI sin repetir', () => {
    const claves = parametros.SITEMAP_ESTADOS;
    expect(new Set(claves).size).toBe(claves.length);
    for (const c of claves) expect(c).toMatch(/^(0[1-9]|[12]\d|3[0-2])$/);
  });
});

describe('fichas de un estado', () => {
  it('solo las indexables (RN-05), en su ruta canónica y con la fecha de su último cambio', async () => {
    db.exec("UPDATE precios_actuales SET desde = '2026-12-19' WHERE place_id = 1");
    db.exec(
      "UPDATE precios_actuales SET desde = '2026-12-21' WHERE place_id = 1 AND producto = 'diesel'",
    );
    const fichas = await leerFichasSitemap(d1 as never, '02');
    expect(fichas).toContainEqual({
      ruta: '/gasolineras/baja-california/tijuana/av-juarez-107-pl-9001-exp-es-2016/',
      cambio: '2026-12-21',
    });
    const rutas = fichas.map((f) => f.ruta).join('\n');
    // Sin calle (12 y 18), sin municipio (14), de baja (16) y de otro estado (13).
    for (const fuera of ['9012', '9018', '9014', '9016', '9013'])
      expect(rutas, fuera).not.toContain(`pl-${fuera}-`);
  });

  it('sin precio vigente no va, y un permiso repetido sale una vez', async () => {
    db.exec("UPDATE precios_actuales SET ausente_desde = '2026-12-22' WHERE place_id = 1");
    db.exec("UPDATE estaciones SET permiso = 'PL/9002/EXP/ES/2016' WHERE place_id = 3");
    const rutas = (await leerFichasSitemap(d1 as never, '02')).map((f) => f.ruta);
    expect(rutas.filter((r) => r.includes('pl-9001-'))).toEqual([]);
    expect(rutas.filter((r) => r.includes('pl-9002-'))).toEqual([
      '/gasolineras/baja-california/tijuana/av-revolucion-114-pl-9002-exp-es-2016/',
    ]);
  });

  it('no lee la tabla estaciones ni la razón social (RN-03)', async () => {
    await leerFichasSitemap(d1 as never, '02');
    await leerGeografiaSitemap(d1 as never);
    for (const sql of d1.consultas) {
      expect(sql).not.toMatch(/razon_social/i);
      expect(sql).not.toMatch(/\bestaciones\b(?!_publicas)/i);
    }
  });
});

describe('geografía', () => {
  it('estados y municipios con algún precio; el estado lleva el cambio más nuevo de los suyos', async () => {
    db.exec("UPDATE precios_actuales SET desde = '2026-12-16'");
    db.exec("UPDATE precios_actuales SET desde = '2026-12-22' WHERE place_id = 11");
    db.exec(
      "INSERT INTO municipios (cvegeo, cve_ent, cve_mun, nombre, slug) VALUES ('02001', '02', '001', 'Vacío', 'vacio')",
    );
    const g = await leerGeografiaSitemap(d1 as never);
    expect(g.slice(0, 3)).toEqual([
      { ruta: '/gasolineras/baja-california/', cambio: '2026-12-22' },
      { ruta: '/gasolineras/baja-california/tecate/', cambio: '2026-12-22' },
      { ruta: '/gasolineras/baja-california/tijuana/', cambio: '2026-12-16' },
    ]);
    expect(g.map((x) => x.ruta)).not.toContain('/gasolineras/baja-california/vacio/');
    // Con estaciones pero sin precio vigente sería una página delgada.
    db.exec(`UPDATE precios_actuales SET ausente_desde = '2026-12-23' WHERE place_id IN
      (SELECT place_id FROM estaciones WHERE cve_ent = '02' AND cve_mun = '003')`);
    expect((await leerGeografiaSitemap(d1 as never)).map((x) => x.ruta)).not.toContain(
      '/gasolineras/baja-california/tecate/',
    );
  });
});

describe('permiso de ubicación', () => {
  it('solo /cerca/ puede pedirla (RN-06)', () => {
    expect(politicaPermisos('/cerca/')).toContain('geolocation=(self)');
    for (const r of ['/', '/gasolineras/jalisco/', '/cerca/20_-101.json', '/no-existe/'])
      expect(politicaPermisos(r), r).toContain('geolocation=()');
  });
});

describe('cabeceras', () => {
  it('sin indexar, toda respuesta lleva noindex; indexable, ninguna', () => {
    expect(cabecerasDe('/', false)['X-Robots-Tag']).toBe('noindex');
    expect(cabecerasDe('/', true)).not.toHaveProperty('X-Robots-Tag');
    expect(cabecerasDe('/', true)['Content-Security-Policy']).toBe("frame-ancestors 'none'");
  });
});
