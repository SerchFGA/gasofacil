// Resumen propio de cada ficha (T-013, RF-004).
import { describe, expect, it } from 'vitest';
import { precioEn, resumenEstacion, type DatosResumen } from '../../src/lib/resumen';

const dias = (promedios: number[]) =>
  promedios.map((centavos, i) => ({
    fecha: `2026-12-${String(i + 1).padStart(2, '0')}`,
    centavos,
  }));

const base: DatosResumen = {
  municipio: 'Tijuana',
  fecha: '2026-12-08',
  tramos: [{ desde: '2026-12-01', hasta: '2026-12-08', centavos: 2300 }],
  promedios: dias([2350, 2350, 2350, 2350, 2350, 2350, 2350, 2350]),
  hoy: [],
  min: 1000,
  max: 4000,
  minDias: 7,
  atipicoPct: 15,
};

describe('precioEn', () => {
  const tramos = [
    { desde: '2026-12-01', hasta: '2026-12-04', centavos: 2300 },
    { desde: '2026-12-04', hasta: '2026-12-06', centavos: 2310 },
    { desde: '2026-12-07', hasta: '2026-12-08', centavos: 2320 },
  ];
  it('el día del cambio ya vale el precio nuevo, y el último día cuenta', () => {
    expect(precioEn(tramos, '2026-12-03', '2026-12-08')).toBe(2300);
    expect(precioEn(tramos, '2026-12-04', '2026-12-08')).toBe(2310);
    expect(precioEn(tramos, '2026-12-08', '2026-12-08')).toBe(2320);
  });
  it('sin precio ese día no inventa uno', () => {
    expect(precioEn(tramos, '2026-12-06', '2026-12-08')).toBeNull();
    expect(precioEn(tramos, '2026-11-30', '2026-12-08')).toBeNull();
  });
});

describe('resumenEstacion', () => {
  it('siempre abajo del promedio', () => {
    expect(resumenEstacion(base)).toEqual([
      'En los últimos 8 días con dato, su regular estuvo siempre más barata que el promedio de Tijuana: $0.50 menos, en promedio.',
      'Su regular cuesta $23.00 y no ha cambiado desde el 1 de diciembre de 2026.',
    ]);
  });

  it('unos días abajo, otros arriba y otros igual', () => {
    const r = resumenEstacion({
      ...base,
      promedios: dias([2350, 2350, 2350, 2350, 2350, 2290, 2290, 2300]),
    });
    expect(r[0]).toBe(
      'En los últimos 8 días con dato, su regular estuvo más barata que el promedio de Tijuana 5 días, más cara 2 e igual 1: $0.29 menos, en promedio.',
    );
  });

  it('singular y sin diferencia en promedio', () => {
    const r = resumenEstacion({
      ...base,
      promedios: dias([2310, 2290, 2300, 2300, 2300, 2300, 2300, 2300]),
    });
    expect(r[0]).toContain('más barata que el promedio de Tijuana 1 día, más cara 1 e igual 6.');
  });

  it('con pocos días no dice cómo suele estar', () => {
    expect(resumenEstacion({ ...base, promedios: base.promedios.slice(0, 6) })).toHaveLength(1);
  });

  it('dice cuánto subió o bajó desde el primer dato', () => {
    const tramos = [
      { desde: '2026-12-01', hasta: '2026-12-05', centavos: 2300 },
      { desde: '2026-12-05', hasta: '2026-12-08', centavos: 2340 },
    ];
    expect(resumenEstacion({ ...base, tramos }).at(-1)).toBe(
      'Su regular subió $0.40 desde el 1 de diciembre de 2026: de $23.00 a $23.40.',
    );
    const vuelta = [...tramos, { desde: '2026-12-08', hasta: '2026-12-08', centavos: 2300 }];
    expect(resumenEstacion({ ...base, tramos: vuelta }).at(-1)).toBe(
      'Su regular cuesta $23.00, lo mismo que el 1 de diciembre de 2026, aunque cambió en medio.',
    );
  });

  it('un precio fuera del rango válido no entra a ninguna cuenta (RN-02)', () => {
    const tramos = [
      { desde: '2026-12-01', hasta: '2026-12-04', centavos: 1 },
      { desde: '2026-12-04', hasta: '2026-12-08', centavos: 2300 },
    ];
    // Quedan cinco días: ya no alcanzan.
    expect(resumenEstacion({ ...base, tramos })).toEqual([]);
    expect(
      resumenEstacion({
        ...base,
        tramos: [{ desde: '2026-12-01', hasta: '2026-12-08', centavos: 1 }],
      }),
    ).toEqual([]);
  });

  it('un precio pasado muy por debajo de su municipio no entra, y no se dice que no cambió', () => {
    const tramos = [
      { desde: '2026-12-01', hasta: '2026-12-02', centavos: 1200 },
      { desde: '2026-12-02', hasta: '2026-12-08', centavos: 2300 },
    ];
    expect(resumenEstacion({ ...base, tramos })).toEqual([
      'En los últimos 7 días con dato, su regular estuvo siempre más barata que el promedio de Tijuana: $0.50 menos, en promedio.',
    ]);
  });

  it('si el precio de hoy es el raro, no presenta el anterior como actual', () => {
    const tramos = [
      { desde: '2026-12-01', hasta: '2026-12-05', centavos: 2300 },
      { desde: '2026-12-05', hasta: '2026-12-08', centavos: 2340 },
      { desde: '2026-12-08', hasta: '2026-12-08', centavos: 1900 },
    ];
    expect(resumenEstacion({ ...base, tramos })).toEqual([]);
  });

  it('con un precio pasado descartado sí dice cuánto cambió entre los buenos', () => {
    const tramos = [
      { desde: '2026-12-01', hasta: '2026-12-04', centavos: 2300 },
      { desde: '2026-12-04', hasta: '2026-12-05', centavos: 1200 },
      { desde: '2026-12-05', hasta: '2026-12-08', centavos: 2340 },
    ];
    expect(resumenEstacion({ ...base, tramos }).at(-1)).toBe(
      'Su regular subió $0.40 desde el 1 de diciembre de 2026: de $23.00 a $23.40.',
    );
  });

  it('si ya no vende regular no habla de lo que cuesta', () => {
    const tramos = [{ desde: '2026-12-01', hasta: '2026-12-05', centavos: 2300 }];
    expect(resumenEstacion({ ...base, tramos, minDias: 2 })).toEqual([]);
  });

  it('premium y diésel de hoy contra el municipio', () => {
    expect(
      resumenEstacion({
        ...base,
        tramos: [],
        hoy: [
          { producto: 'premium', centavos: 2530, promedio: 2500 },
          { producto: 'diesel', centavos: 2600, promedio: 2610 },
        ],
      }),
    ).toEqual(['Su premium cuesta $0.30 más que el promedio de Tijuana y su diésel, $0.10 menos.']);
    expect(
      resumenEstacion({
        ...base,
        tramos: [],
        hoy: [{ producto: 'diesel', centavos: 2600, promedio: 2600 }],
      }),
    ).toEqual(['Su diésel cuesta lo mismo que el promedio de Tijuana.']);
  });
});
