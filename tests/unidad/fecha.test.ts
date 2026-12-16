import { describe, expect, it } from 'vitest';
import { fechaCneDe } from '../../scripts/ingesta/fecha.ts';

// La CNE publica a las 18:00 de la Ciudad de México (UTC-6, sin horario de verano).
describe('fechaCneDe', () => {
  it('después de las 18:00 de México el dato es de ese día', () => {
    expect(fechaCneDe(new Date('2026-12-16T00:20:00Z'), 18)).toBe('2026-12-15'); // 18:20 del 15
  });
  it('antes de las 18:00 de México el dato vigente es del día anterior', () => {
    expect(fechaCneDe(new Date('2026-12-16T12:20:00Z'), 18)).toBe('2026-12-15'); // 06:20 del 16
  });
  it('a las 21:20 de México sigue siendo el dato de ese día', () => {
    expect(fechaCneDe(new Date('2026-12-16T03:20:00Z'), 18)).toBe('2026-12-15'); // 21:20 del 15
  });
  it('el borde: 17:59 es del día anterior y 18:00 ya es de ese día', () => {
    expect(fechaCneDe(new Date('2026-12-15T23:59:00Z'), 18)).toBe('2026-12-14'); // 17:59 del 15
    expect(fechaCneDe(new Date('2026-12-16T00:00:00Z'), 18)).toBe('2026-12-15'); // 18:00 del 15
  });
  it('cruza bien el cambio de mes y de año', () => {
    expect(fechaCneDe(new Date('2027-01-01T10:00:00Z'), 18)).toBe('2026-12-31');
  });
});
