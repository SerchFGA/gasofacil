// T-013 (RF-003, RN-02): todo dato marcado por la ingesta se muestra con su aviso. Solo
// FUERA_DE_RANGO sale además de promedios, posición, mínimo y orden (decisión del 2026-12-17).
import { describe, expect, it } from 'vitest';
import { avisosPrecio, fueraDeRango, hayDuda, tienePunto } from '../../src/lib/banderas';

describe('avisos de las banderas', () => {
  it('sin banderas no hay aviso', () => {
    expect(avisosPrecio('regular', '', '')).toEqual([]);
    expect(avisosPrecio('regular', null, null)).toEqual([]);
  });

  it('cada bandera de precio de la ingesta tiene su aviso', () => {
    for (const b of ['FUERA_DE_RANGO', 'SALTO_BRUSCO', 'SOBRE_TOPE']) {
      const a = avisosPrecio('regular', b, '');
      expect(a, b).toHaveLength(1);
      expect(a[0]!.corto.length, b).toBeGreaterThan(0);
      expect(a[0]!.largo.length, b).toBeGreaterThan(a[0]!.corto.length);
    }
  });

  it('varias banderas juntas dan varios avisos, el de dudoso primero', () => {
    const a = avisosPrecio('regular', 'SOBRE_TOPE,FUERA_DE_RANGO,SALTO_BRUSCO', '');
    expect(a).toHaveLength(3);
    expect(a[0]!.corto).toMatch(/Dudoso/);
  });

  it('premium menor que regular avisa en la regular y en la premium, no en el diésel', () => {
    expect(avisosPrecio('regular', '', 'PREMIUM_MENOR_REGULAR')).toHaveLength(1);
    expect(avisosPrecio('premium', '', 'PREMIUM_MENOR_REGULAR')).toHaveLength(1);
    expect(avisosPrecio('diesel', '', 'PREMIUM_MENOR_REGULAR')).toEqual([]);
  });

  it('las banderas de ubicación no son avisos de precio', () => {
    expect(avisosPrecio('regular', '', 'SIN_COORDENADAS,FUERA_DE_MEXICO,SIN_UBICACION')).toEqual(
      [],
    );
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
    expect(hayDuda(avisosPrecio('regular', 'SALTO_BRUSCO', ''))).toBe(true);
    expect(hayDuda(avisosPrecio('regular', 'FUERA_DE_RANGO', ''))).toBe(true);
    expect(hayDuda(avisosPrecio('regular', '', 'PREMIUM_MENOR_REGULAR'))).toBe(true);
    expect(hayDuda(avisosPrecio('regular', 'SOBRE_TOPE', ''))).toBe(false);
    expect(hayDuda([])).toBe(false);
  });
});
