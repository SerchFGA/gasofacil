// T-013 (RF-003, RN-02): todo dato marcado por la ingesta se muestra con su aviso. Solo
// FUERA_DE_RANGO sale además de promedios, posición, mínimo y orden (decisión del 2026-12-17).
import { describe, expect, it } from 'vitest';
import {
  avisosPrecio,
  esAtipicoBajo,
  fueraDeRango,
  hayDuda,
  tienePunto,
  type Producto,
} from '../../src/lib/banderas';

// Sin mediana: aquí solo cuentan las banderas que escribió la ingesta.
const avisos = (p: Producto, banderas: string | null, estacion: string | null) =>
  avisosPrecio(p, { centavos: 2400, banderas }, estacion, null);

describe('avisos de las banderas', () => {
  it('sin banderas no hay aviso', () => {
    expect(avisos('regular', '', '')).toEqual([]);
    expect(avisos('regular', null, null)).toEqual([]);
  });

  it('el corto lleva ⚠ si y solo si pone en duda el dato: «Tu ahorro» se fía de eso', () => {
    const mediana = { mediana: 4000, n: 100 };
    const todos = avisosPrecio(
      'regular',
      { centavos: 2400, banderas: 'SALTO_BRUSCO,SOBRE_TOPE' },
      'PREMIUM_MENOR_REGULAR',
      mediana,
    ).concat(avisos('regular', 'FUERA_DE_RANGO', ''));
    expect(todos).toHaveLength(5);
    for (const a of todos) expect(a.corto.startsWith('⚠'), a.corto).toBe(a.duda);
  });

  it('cada bandera de precio de la ingesta tiene su aviso', () => {
    for (const b of ['FUERA_DE_RANGO', 'SALTO_BRUSCO', 'SOBRE_TOPE']) {
      const a = avisos('regular', b, '');
      expect(a, b).toHaveLength(1);
      expect(a[0]!.corto.length, b).toBeGreaterThan(0);
      expect(a[0]!.largo.length, b).toBeGreaterThan(a[0]!.corto.length);
    }
  });

  it('varias banderas juntas dan varios avisos, el de dudoso primero', () => {
    const a = avisos('regular', 'SOBRE_TOPE,FUERA_DE_RANGO,SALTO_BRUSCO', '');
    expect(a).toHaveLength(3);
    expect(a[0]!.corto).toMatch(/Dudoso/);
  });

  it('premium menor que regular avisa en la regular y en la premium, no en el diésel', () => {
    expect(avisos('regular', '', 'PREMIUM_MENOR_REGULAR')).toHaveLength(1);
    expect(avisos('premium', '', 'PREMIUM_MENOR_REGULAR')).toHaveLength(1);
    expect(avisos('diesel', '', 'PREMIUM_MENOR_REGULAR')).toEqual([]);
  });

  it('las banderas de ubicación no son avisos de precio', () => {
    expect(avisos('regular', '', 'SIN_COORDENADAS,FUERA_DE_MEXICO,SIN_UBICACION')).toEqual([]);
  });

  it('una bandera que contiene a otra no se confunde', () => {
    expect(fueraDeRango('FUERA_DE_RANGO')).toBe(true);
    expect(fueraDeRango('SALTO_BRUSCO,FUERA_DE_RANGO')).toBe(true);
    expect(fueraDeRango('NO_FUERA_DE_RANGO_X')).toBe(false);
    expect(fueraDeRango(null)).toBe(false);
  });

  it('un punto sirve solo con coordenadas y sin bandera de ubicación', () => {
    expect(tienePunto({ lat: 32.5, lon: -117, banderas: '' })).toBe(true);
    expect(tienePunto({ lat: null, lon: -117, banderas: '' })).toBe(false);
    expect(tienePunto({ lat: 0, lon: 0, banderas: 'FUERA_DE_MEXICO' })).toBe(false);
    expect(tienePunto({ lat: 0, lon: 0, banderas: 'SIN_COORDENADAS' })).toBe(false);
    // La estación dejó de venir en el archivo de ubicaciones: conserva un punto que la CNE ya no da.
    expect(tienePunto({ lat: 32.5, lon: -117, banderas: 'SIN_UBICACION' })).toBe(false);
  });

  it('hay duda del dato con cada bandera menos la del tope, que es un precio cierto', () => {
    expect(hayDuda(avisos('regular', 'SALTO_BRUSCO', ''))).toBe(true);
    expect(hayDuda(avisos('regular', 'FUERA_DE_RANGO', ''))).toBe(true);
    expect(hayDuda(avisos('regular', '', 'PREMIUM_MENOR_REGULAR'))).toBe(true);
    expect(hayDuda(avisos('regular', 'SOBRE_TOPE', ''))).toBe(false);
    expect(hayDuda([])).toBe(false);
  });
});

describe('precio atípico (ATIPICO_BAJO)', () => {
  const con = (centavos: number, mediana: { mediana: number; n: number } | null, banderas = '') =>
    avisosPrecio('regular', { centavos, banderas }, '', mediana);

  it('avisa desde el umbral exacto, en centavos enteros', () => {
    // 15% debajo de 2340 es 1989.
    expect(con(1989, { mediana: 2340, n: 5 })).toHaveLength(1);
    expect(con(1990, { mediana: 2340, n: 5 })).toEqual([]);
    expect(con(3900, { mediana: 2340, n: 5 })).toEqual([]);
  });

  it('pone en duda el dato: no va en la descripción ni en el JSON-LD', () => {
    expect(hayDuda(con(1865, { mediana: 2340, n: 242 }))).toBe(true);
  });

  // San Pablo del Monte, Tlaxcala (2026-12-29): 15.94, 23.70, 23.80 y 23.80, sin aviso y como la más
  // barata del estado. Con cuatro, un solo dato malo no mueve la mediana.
  it('con cuatro estaciones ya se evalúa', () => {
    expect(con(1594, { mediana: 2375, n: 4 }).map((a) => a.corto)).toEqual([
      '⚠ Muy por debajo de lo normal, confírmalo',
    ]);
    expect(con(2370, { mediana: 2375, n: 4 })).toEqual([]);
  });

  it('con pocas estaciones o sin mediana no se evalúa', () => {
    expect(con(1865, { mediana: 2340, n: 3 })).toEqual([]);
    expect(con(1865, null)).toEqual([]);
  });

  it('un precio fuera de rango lleva solo ese aviso', () => {
    expect(con(1, { mediana: 2340, n: 242 }, 'FUERA_DE_RANGO').map((a) => a.corto)).toEqual([
      '⚠ Dudoso',
    ]);
    expect(
      esAtipicoBajo({ centavos: 1, banderas: 'FUERA_DE_RANGO' }, { mediana: 2340, n: 9 }),
    ).toBe(false);
  });
});
