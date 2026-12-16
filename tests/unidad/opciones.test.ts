// T-007: la línea de comandos de la ingesta no acepta formas que se ignorarían en silencio.
import { describe, expect, it } from 'vitest';
import { esFechaValida, leerOpciones } from '../../scripts/ingesta/opciones.ts';

describe('leerOpciones', () => {
  it('lee opciones con valor y banderas', () => {
    expect(
      leerOpciones(['--prices', 'p.xml', '--places', 'u.xml', '--fecha', '2026-12-15', '--d1']),
    ).toMatchObject({ prices: 'p.xml', places: 'u.xml', fecha: '2026-12-15', d1: true });
  });
  it('ignora el separador -- que pasa pnpm', () => {
    expect(leerOpciones(['--', '--sqlite', 'x.db'])).toMatchObject({ sqlite: 'x.db' });
  });
  it('rechaza la forma --opcion=valor, que antes se ignoraba', () => {
    expect(() => leerOpciones(['--fecha=2026-12-15', '--sqlite', 'x.db'])).toThrow(/=/);
  });
  it('rechaza una opción cuyo valor es otra opción', () => {
    expect(() => leerOpciones(['--sqlite', '--crudo', 'c'])).toThrow(/--sqlite/);
    expect(() => leerOpciones(['--sqlite'])).toThrow(/--sqlite/);
  });
  it('rechaza opciones desconocidas y argumentos sueltos', () => {
    expect(() => leerOpciones(['--sqlit', 'x.db'])).toThrow(/--sqlit/);
    expect(() => leerOpciones(['x.db'])).toThrow(/x\.db/);
  });
  it('rechaza una fecha que no existe en el calendario', () => {
    expect(() =>
      leerOpciones(['--prices', 'p', '--places', 'u', '--fecha', '2026-13-45', '--sqlite', 'x']),
    ).toThrow(/2026-13-45/);
  });
});

describe('esFechaValida', () => {
  it('acepta fechas reales, incluido el 29 de febrero bisiesto', () => {
    expect(esFechaValida('2026-12-15')).toBe(true);
    expect(esFechaValida('2028-02-29')).toBe(true);
  });
  it('rechaza fechas imposibles o mal formadas', () => {
    for (const f of [
      '2026-02-29',
      '2026-04-31',
      '2026-13-01',
      '2026-00-10',
      '15/12/2026',
      '2026-1-5',
    ])
      expect(esFechaValida(f)).toBe(false);
  });
});
