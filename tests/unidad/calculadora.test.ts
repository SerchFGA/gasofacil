// T-011 (RF-008): lo que Google lee de la calculadora.
import { describe, expect, it } from 'vitest';
import { calculadoraLd } from '../../src/lib/seo/jsonld';
import { descripcionCalculadora, TITULO_CALCULADORA } from '../../src/lib/seo/textos';

describe('calculadora', () => {
  it('título y descripción caben, con y sin dato', () => {
    expect(TITULO_CALCULADORA.length).toBeLessThanOrEqual(65);
    const d = descripcionCalculadora(40, 2390, '2026-12-23');
    expect(d).toContain('$956.00');
    expect(d.length).toBeLessThanOrEqual(160);
    expect(descripcionCalculadora(40, undefined, null)).not.toMatch(/\$|undefined|null/);
  });

  it('el JSON-LD lleva la URL absoluta y dice que es gratis', () => {
    expect(calculadoraLd('https://x.mx')).toMatchObject({
      '@type': 'WebApplication',
      url: 'https://x.mx/calculadora/',
      offers: { price: '0', priceCurrency: 'MXN' },
    });
  });
});
