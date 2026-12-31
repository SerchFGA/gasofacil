import { describe, expect, it } from 'vitest';
import { costoViaje, LIMITES, numeroEn } from '../../src/lib/viaje';

const base = { km: 300, idaYVuelta: false, rendimiento: 12, precio: 2390, casetas: 0 };

describe('costo de un viaje (RF-019)', () => {
  it('litros por el precio, en centavos enteros', () => {
    expect(costoViaje(base)).toEqual({ litros: 25, gasolina: 59750, total: 59750 });
    const r = costoViaje({ ...base, km: 100, rendimiento: 13.7 });
    expect(Number.isInteger(r.gasolina)).toBe(true);
    expect(r.gasolina).toBe(17445);
  });
  it('ida y vuelta duplica la gasolina, no las casetas', () => {
    expect(costoViaje({ ...base, idaYVuelta: true, casetas: 45000 })).toEqual({
      litros: 50,
      gasolina: 119500,
      total: 164500,
    });
  });
  it('lee lo escrito con comas y signo, y no adivina lo que no es un número', () => {
    expect(numeroEn('1,250', LIMITES.km)).toBe(1250);
    expect(numeroEn('$ 450.50', LIMITES.casetas)).toBe(450.5);
    expect(numeroEn('12.5', LIMITES.rendimiento)).toBe(12.5);
    for (const t of ['', 'abc', '-3', '0', '1e3', '12.', '12,5', '1,25', '99999'])
      expect(numeroEn(t, LIMITES.km), t).toBeNull();
  });
});
