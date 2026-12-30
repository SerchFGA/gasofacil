// T-013 bloque 2: gráfica escalonada del historial en SVG generado en servidor (RF-004, RN-02).
import { describe, expect, it } from 'vitest';
import { trazoEscalonado, ultimoCambio } from '../../src/lib/grafica';

const RANGO = { min: 1000, max: 4000 };

describe('último cambio de precio', () => {
  const t = (desde: string, centavos: number) => ({ desde, hasta: '2026-12-29', centavos });
  it('es el día en que empezó el precio de ahora', () => {
    expect(ultimoCambio([t('2026-12-10', 2300), t('2026-12-15', 2400)])).toBe('2026-12-15');
  });
  it('un producto que falta unos días y regresa al mismo precio no cambió', () => {
    expect(
      ultimoCambio([t('2026-12-10', 2300), t('2026-12-15', 2400), t('2026-12-20', 2400)]),
    ).toBe('2026-12-15');
  });
  it('sin cambios no hay fecha', () => {
    expect(ultimoCambio([t('2026-12-10', 2300)])).toBeNull();
    expect(ultimoCambio([])).toBeNull();
  });
});

describe('trazo escalonado', () => {
  it('un tramo por periodo, en orden de fecha, dentro del lienzo', () => {
    const t = trazoEscalonado(
      [
        { desde: '2026-12-10', hasta: '2026-12-15', centavos: 2300 },
        { desde: '2026-12-15', hasta: '2026-12-20', centavos: 2400 },
      ],
      { ...RANGO, ancho: 100, alto: 40 },
    );
    expect(t.omitidos).toBe(0);
    expect(t.d.startsWith('M0 ')).toBe(true);
    // Cada número del trazo cae dentro del lienzo.
    for (const n of t.d.match(/-?\d+(\.\d+)?/g)!.map(Number)) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(100);
    }
    expect(t.minimo).toBe(2300);
    expect(t.maximo).toBe(2400);
  });

  it('omite los tramos fuera del rango válido y los cuenta (nunca los dibuja en silencio)', () => {
    const t = trazoEscalonado(
      [
        { desde: '2026-12-10', hasta: '2026-12-11', centavos: 1 },
        { desde: '2026-12-11', hasta: '2026-12-20', centavos: 2400 },
      ],
      { ...RANGO, ancho: 100, alto: 40 },
    );
    expect(t.omitidos).toBe(1);
    expect(t.minimo).toBe(2400);
  });

  it('un hueco entre tramos corta la línea', () => {
    const t = trazoEscalonado(
      [
        { desde: '2026-12-10', hasta: '2026-12-12', centavos: 2300 },
        { desde: '2026-12-15', hasta: '2026-12-20', centavos: 2400 },
      ],
      { ...RANGO, ancho: 100, alto: 40 },
    );
    expect(t.d.match(/M/g)).toHaveLength(2);
    expect(t.d).not.toContain('V');
  });

  it('sin tramos válidos no hay trazo', () => {
    const t = trazoEscalonado([], { ...RANGO, ancho: 100, alto: 40 });
    expect(t.d).toBe('');
  });

  it('un solo tramo que empieza y termina el mismo día no da una gráfica vacía', () => {
    const t = trazoEscalonado([{ desde: '2026-12-20', hasta: '2026-12-20', centavos: 2400 }], {
      ...RANGO,
      ancho: 100,
      alto: 40,
    });
    expect(t).toEqual({ d: '', omitidos: 0, minimo: 2400, maximo: 2400 });
  });

  it('un precio plano se dibuja a media altura', () => {
    const t = trazoEscalonado([{ desde: '2026-12-10', hasta: '2026-12-20', centavos: 2400 }], {
      ...RANGO,
      ancho: 100,
      alto: 40,
    });
    expect(t.d).toBe('M0 20H100');
  });
});
