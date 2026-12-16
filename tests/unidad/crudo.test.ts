import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { guardarCrudo, rutaCrudo } from '../../scripts/ingesta/crudo.ts';

describe('crudo', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('la ruta va por fecha del dato', () => {
    expect(rutaCrudo('2026-12-15', 'prices')).toBe('crudo/2026/12/15/prices.xml.gz');
  });

  it('guarda los dos archivos comprimidos y se recuperan tal cual', () => {
    dir = mkdtempSync(join(tmpdir(), 'crudo-'));
    const bom = String.fromCharCode(0xfeff);
    const archivos = guardarCrudo(
      dir,
      '2026-12-15',
      `${bom}<places>p</places>`,
      '<places>u</places>',
    );
    expect(archivos.map((a) => a.replaceAll('\\', '/').split('/crudo/')[1])).toEqual([
      '2026/12/15/prices.xml.gz',
      '2026/12/15/places.xml.gz',
    ]);
    expect(gunzipSync(readFileSync(archivos[0]!)).toString('utf8')).toBe(
      `${bom}<places>p</places>`,
    );
  });

  it('rechaza una fecha mal formada', () => {
    expect(() => rutaCrudo('15/12/2026', 'prices')).toThrow();
  });
});
