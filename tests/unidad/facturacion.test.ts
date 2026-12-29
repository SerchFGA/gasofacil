// T-011 (RF-007): cada guía dice de dónde salió y cuándo se verificó. El esquema completo lo valida
// Astro al construir (src/content.config.ts); aquí va lo que el esquema no ve.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cabecerasDe } from '../../src/lib/seo/cabeceras';
import {
  descripcionCalculadora,
  descripcionGuia,
  TITULO_CALCULADORA,
  tituloGuia,
} from '../../src/lib/seo/textos';
import { articuloLd, preguntasLd } from '../../src/lib/seo/jsonld';

const DIR = 'src/content/facturacion';
const guias = readdirSync(DIR).map((n) => ({ n, t: readFileSync(`${DIR}/${n}`, 'utf8') }));
const campo = (t: string, c: string) => t.match(new RegExp(`^${c}: *'?([^'\\n]+)`, 'm'))?.[1] ?? '';

describe('guías de facturación', () => {
  it('hay al menos ocho, con portal, fuentes y fecha de verificación que ya pasó', () => {
    expect(guias.length).toBeGreaterThanOrEqual(8);
    const hoy = new Date().toISOString().slice(0, 10);
    for (const { n, t } of guias) {
      expect(n).toMatch(/^[a-z0-9-]+\.md$/);
      expect(campo(t, 'portal'), n).toMatch(/^https:\/\//);
      expect(t, n).toMatch(/^fuentes:\n {2}- nombre: .+\n {4}url: https:\/\//m);
      expect(campo(t, 'verificado_el'), n).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(campo(t, 'verificado_el') <= hoy, n).toBe(true);
      expect(t.includes('\u2014'), `${n} tiene una raya`).toBe(false);
    }
  });

  it('un plazo sin ver va nulo: no se inventa ni se muestra como plazo', () => {
    const sinVer = guias.filter(({ t }) => campo(t, 'plazo_sin_ver') === 'true');
    expect(sinVer.length).toBeGreaterThan(0);
    for (const { n, t } of sinVer) expect(campo(t, 'plazo'), n).toBe('null');
  });

  it('título y descripción caben en el resultado de Google', () => {
    for (const { t } of guias) {
      const marca = campo(t, 'marca');
      expect(tituloGuia(marca)).toContain(marca);
      expect(tituloGuia(marca).length, marca).toBeLessThanOrEqual(65);
      const plazo = campo(t, 'plazo');
      expect(
        descripcionGuia(marca, plazo === 'null' ? null : plazo).length,
        marca,
      ).toBeLessThanOrEqual(160);
      expect(descripcionGuia(marca, null)).not.toMatch(/plazo/i);
    }
  });

  it('la calculadora también cabe, con y sin dato', () => {
    expect(TITULO_CALCULADORA.length).toBeLessThanOrEqual(65);
    const d = descripcionCalculadora(40, 2390, '2026-12-23');
    expect(d).toContain('$956.00');
    expect(d.length).toBeLessThanOrEqual(160);
    expect(descripcionCalculadora(40, undefined, null)).not.toMatch(/\$|undefined|null/);
  });

  it('las páginas fijas llevan las mismas cabeceras que pone el Worker', () => {
    const fijas = readFileSync('public/_headers', 'utf8');
    for (const [nombre, valor] of Object.entries(cabecerasDe('/facturacion/', true)))
      expect(fijas).toContain(`  ${nombre}: ${valor}\n`);
  });

  it('el JSON-LD lleva la fecha verificada y las preguntas tal cual', () => {
    const a = articuloLd({ sitio: 'https://x.mx', ruta: '/f/', titulo: 'T', fecha: '2026-12-29' });
    expect(a).toMatchObject({
      '@type': 'Article',
      dateModified: '2026-12-29',
      url: 'https://x.mx/f/',
    });
    expect(preguntasLd([{ p: '¿A?', r: 'B.' }])).toMatchObject({
      '@type': 'FAQPage',
      mainEntity: [{ '@type': 'Question', name: '¿A?', acceptedAnswer: { text: 'B.' } }],
    });
  });
});
