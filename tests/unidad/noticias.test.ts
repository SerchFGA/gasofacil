// Noticias (T-022, RF-021): las cifras de las notas contra los datos que ya usa el sitio, y la semana.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import impuesto from '../../src/content/precio-2027/impuesto.json';
import { ordenarNoticias } from '../../src/lib/noticias';
import { cambioEnPalabras, resumirSemana, type FilaSemana } from '../../src/lib/semana';
import { noticiaLd } from '../../src/lib/seo/jsonld';
import { descripcionSemana, TITULO_NOTICIAS, TITULO_SEMANA } from '../../src/lib/seo/textos';

const DIR = 'src/content/noticias';
const nota = (id: string) => readFileSync(`${DIR}/${id}.md`, 'utf8');
const diez = (n: number) => `$${(n / 10000).toFixed(4)}`;

describe('notas', () => {
  it('la del impuesto trae las cuotas que se leyeron en el Diario Oficial', () => {
    const texto = nota('impuesto-gasolina-enero-2027');
    const [antes, ahora] = ['2026-12-26', '2027-01-01'].map((d) =>
      impuesto.periodos.find((p) => p.desde === d)!,
    );
    for (const [nombre, k] of [
      ['Regular', 'regular'],
      ['Premium', 'premium'],
      ['Diésel', 'diesel'],
    ] as const)
      expect(texto).toContain(
        `['${nombre}', '${diez(antes!.cuota[k])}', '${diez(ahora!.cuota[k])}']`,
      );
    expect(texto).toContain(`${diez(ahora!.estimulo.diesel)} por litro`);
    expect(texto).toContain(diez(antes!.estimulo.diesel));
    for (const n of [impuesto.anual.nota, antes!.nota, ahora!.nota])
      expect(texto).toContain(`sidof.segob.gob.mx/notas/${n}`);
    // «42 centavos más».
    expect(texto).toContain(`descuento de ${Math.round(antes!.estimulo.regular / 100)} centavos`);
    expect(antes!.estimulo.premium).toBe(0);
    const sube = Math.round((ahora!.cuota.regular - antes!.cuota.regular) / 100);
    expect(texto).toContain(`${sube} centavos más`);
  });
  it('títulos que caben, sin raya, y enlaces internos con barra final', () => {
    for (const f of readdirSync(DIR)) {
      const texto = nota(f.replace('.md', ''));
      expect(texto, f).not.toMatch(/\u2014/);
      const titulo = /titulo_seo: '(.+)'/.exec(texto)![1]!;
      expect(`${titulo} | gasofacil`.length, f).toBeLessThanOrEqual(65);
      expect(/descripcion: '(.+)'/.exec(texto)![1]!.length, f).toBeLessThanOrEqual(160);
      for (const [, ruta] of texto.matchAll(/ruta: '([^']+)'/g))
        expect(ruta, f).toMatch(/^\/.*\/$/);
    }
    expect(TITULO_NOTICIAS.length).toBeLessThanOrEqual(65);
    expect(TITULO_SEMANA.length).toBeLessThanOrEqual(65);
  });
  it('de la más nueva a la más vieja', () => {
    const n = (id: string, publicada: string, orden: number) => ({
      id,
      data: { publicada, orden },
    });
    const ids = ordenarNoticias([
      n('b', '2027-01-01', 2),
      n('c', '2026-12-01', 1),
      n('a', '2027-01-01', 1),
      n('z', '2027-02-01', 9),
    ]).map((x) => x.id);
    expect(ids).toEqual(['z', 'a', 'b', 'c']);
  });
  it('JSON-LD con sus dos fechas', () => {
    expect(
      noticiaLd({
        sitio: 'https://gasofacil.mx',
        ruta: '/noticias/x/',
        titulo: 'X',
        publicada: '2027-01-01',
        cambiada: '2027-01-02',
      }),
    ).toMatchObject({
      '@type': 'NewsArticle',
      datePublished: '2027-01-01',
      dateModified: '2027-01-02',
      image: ['https://gasofacil.mx/compartir.png'],
    });
  });
});

describe('la semana', () => {
  const dias = { desde: '2026-12-26', hasta: '2027-01-01' };
  const f = (clave: string, antes: number, hoy: number, producto = 'regular') =>
    ({ clave, producto, antes, hoy, ...dias }) as FilaSemana;
  it('ordena lo que subió, lo que bajó y lo más barato', () => {
    const s = resumirSemana(
      [
        f('01', 2400, 2405),
        f('02', 2400, 2390),
        f('03', 2300, 2300),
        f('04', 2400, 2420),
        f('04', 1, 9999, 'diesel'),
        f('MX', 2700, 2698, 'diesel'),
        f('MX', 2373, 2374),
      ],
      2,
    )!;
    expect(s.pais.map((p) => [p.producto, p.cambio])).toEqual([
      ['regular', 1],
      ['diesel', -2],
    ]);
    expect(s.subieron.map((e) => e.clave)).toEqual(['04', '01']);
    expect(s.bajaron.map((e) => e.clave)).toEqual(['02']);
    expect(s.baratos.map((e) => e.clave)).toEqual(['03', '02']);
  });
  it('sin dos días distintos no hay semana', () => {
    expect(resumirSemana([], 5)).toBeNull();
    expect(resumirSemana([{ ...f('MX', 1, 1), desde: dias.hasta }], 5)).toBeNull();
  });
  it('el cambio en palabras', () => {
    expect([0, 1, -1, 12, -250].map(cambioEnPalabras)).toEqual([
      'no cambió',
      'subió 1 centavo',
      'bajó 1 centavo',
      'subió 12 centavos',
      'bajó $2.50',
    ]);
    expect(descripcionSemana(2374, '2027-01-01')).toContain('$23.74 al 1 de enero de 2027');
    expect(descripcionSemana()).toContain('por estado');
  });
});
