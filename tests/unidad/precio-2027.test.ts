// Página del precio en 2027 (T-017, RF-016): el impuesto por periodo y el cambio del promedio.
import { describe, expect, it } from 'vitest';
import impuesto from '../../src/content/precio-2027/impuesto.json' with { type: 'json' };
import {
  cambioDelAno,
  centavosDe,
  estadoPeriodo,
  hoyEnMexico,
  topeVencido,
  ultimoDe2026,
} from '../../src/lib/precio-2027';
import { descripcionPrecio2027, TITULO_PRECIO_2027 } from '../../src/lib/seo/textos';

const antes = ultimoDe2026();

describe('impuesto por periodo', () => {
  it('los periodos van en orden, sin encimarse, y no se afirman antes de leerlos', () => {
    impuesto.periodos.forEach((p, i) => {
      expect(p.desde <= p.hasta).toBe(true);
      if (i > 0) expect(p.desde > impuesto.periodos[i - 1]!.hasta).toBe(true);
    });
    expect(impuesto.verificado_el <= new Date().toISOString().slice(0, 10)).toBe(true);
  });

  it('en 2027 la cuota más el apoyo da la cuota anual del Diario (acuerdo 189/2026)', () => {
    for (const p of impuesto.periodos.filter((x) => x.desde.startsWith('2027'))) {
      const anual = (['regular', 'premium', 'diesel'] as const).map(
        (c) => p.cuota[c] + p.estimulo[c],
      );
      expect(anual).toEqual(Object.values(impuesto.anual.cuota));
    }
  });

  it('compara siempre contra el último periodo de 2026', () => {
    expect(antes.hasta).toBe('2026-12-31');
    expect(centavosDe(antes.cuota.diesel)).toBe(389);
    expect(centavosDe(antes.cuota.regular)).toBe(654);
  });

  it('dice si el periodo no empieza, corre o ya terminó, con los dos extremos dentro', () => {
    const p = { desde: '2027-01-01', hasta: '2027-01-08' };
    expect(estadoPeriodo(p, '2026-12-31')).toBe('antes');
    expect(estadoPeriodo(p, '2027-01-01')).toBe('vigente');
    expect(estadoPeriodo(p, '2027-01-08')).toBe('vigente');
    expect(estadoPeriodo(p, '2027-01-09')).toBe('terminado');
  });

  it('el tope se deja de afirmar cuando pasa el plazo anunciado', () => {
    expect(topeVencido('2027-02-28')).toBe(false);
    expect(topeVencido('2027-03-01')).toBe(true);
  });

  it('el día es el del centro de México, no el de UTC', () => {
    expect(hoyEnMexico(new Date('2027-01-01T03:00:00Z'))).toBe('2026-12-31');
    expect(hoyEnMexico(new Date('2027-01-01T06:00:00Z'))).toBe('2027-01-01');
  });
});

describe('cambio del promedio en el año', () => {
  it('sin un dato de 2027 no hay cambio que contar', () => {
    expect(cambioDelAno({ regular: 2374 }, { regular: 2374 }, '2026-12-31')).toEqual([]);
    expect(cambioDelAno({ regular: 2374 }, { regular: 2374 }, null)).toEqual([]);
  });
  it('en 2027, solo los combustibles con los dos datos', () => {
    expect(
      cambioDelAno({ regular: 2374, diesel: 2699 }, { regular: 2380, premium: 2800 }, '2027-01-05'),
    ).toEqual([{ producto: 'regular', cierre: 2374, hoy: 2380, cambio: 6 }]);
  });
});

it('título y descripción caben, con y sin dato', () => {
  expect(TITULO_PRECIO_2027.length).toBeLessThanOrEqual(65);
  const d = descripcionPrecio2027(2374, '2026-12-30');
  expect(d).toContain('$23.74');
  expect(d.length).toBeLessThanOrEqual(160);
  expect(descripcionPrecio2027(undefined, null)).not.toMatch(/undefined|null|\$/);
});
