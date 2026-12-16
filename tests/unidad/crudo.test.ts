import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { crearSinPisar, guardarCrudo, rutaCrudo } from '../../scripts/ingesta/crudo.ts';

const bytes = (...valores: number[]) => Buffer.from(valores);
const BOM = [0xef, 0xbb, 0xbf];

describe('crudo', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  const nuevoDir = () => (dir = mkdtempSync(join(tmpdir(), 'crudo-')));
  const leer = (ruta: string) => gunzipSync(readFileSync(ruta));

  it('la ruta va por fecha del dato', () => {
    expect(rutaCrudo('2026-12-15', 'prices')).toBe('crudo/2026/12/15/prices.xml.gz');
  });

  it('rechaza una fecha mal formada', () => {
    expect(() => rutaCrudo('15/12/2026', 'prices')).toThrow();
  });

  it('guarda los bytes exactos de los dos archivos, con BOM y bytes no UTF-8', () => {
    nuevoDir();
    const precios = bytes(...BOM, 0x3c, 0x61, 0x3e, 0xe9); // BOM + "<a>" + 0xE9 (Latin-1)
    const lugares = bytes(0x3c, 0x62, 0x3e);
    const r = guardarCrudo(dir, '2026-12-15', precios, lugares);
    expect(r.map((x) => x.estado)).toEqual(['nuevo', 'nuevo']);
    expect(leer(r[0]!.ruta).equals(precios)).toBe(true);
    expect(leer(r[1]!.ruta).equals(lugares)).toBe(true);
  });

  it('un segundo intento idéntico no reescribe nada', () => {
    nuevoDir();
    const primero = guardarCrudo(dir, '2026-12-15', bytes(1, 2), bytes(3));
    const antes = readFileSync(primero[0]!.ruta);
    const r = guardarCrudo(dir, '2026-12-15', bytes(1, 2), bytes(3));
    expect(r.map((x) => x.estado)).toEqual(['igual', 'igual']);
    expect(readFileSync(primero[0]!.ruta).equals(antes)).toBe(true);
  });

  it('repetir una variante ya guardada no falla y la reconoce como igual', () => {
    nuevoDir();
    guardarCrudo(dir, '2026-12-15', bytes(1, 2), bytes(3));
    const segunda = guardarCrudo(dir, '2026-12-15', bytes(9), bytes(3));
    const tercera = guardarCrudo(dir, '2026-12-15', bytes(9), bytes(3));
    expect(tercera.map((x) => x.estado)).toEqual(['igual', 'igual']);
    expect(tercera[0]!.ruta).toBe(segunda[0]!.ruta);
    expect(leer(segunda[0]!.ruta).equals(bytes(9))).toBe(true);
  });

  it('con huella (para R2) cada contenido tiene su propia llave y nada se pisa', () => {
    nuevoDir();
    const a = guardarCrudo(dir, '2026-12-15', bytes(1), bytes(3), { huella: true });
    const b = guardarCrudo(dir, '2026-12-15', bytes(2), bytes(3), { huella: true });
    const a2 = guardarCrudo(dir, '2026-12-15', bytes(1), bytes(3), { huella: true });
    expect(a[0]!.ruta).toMatch(/prices\.[0-9a-f]{8}\.xml\.gz$/);
    expect(b[0]!.ruta).not.toBe(a[0]!.ruta);
    expect(a2[0]!.ruta).toBe(a[0]!.ruta);
    expect(a2[0]!.estado).toBe('igual');
    expect(b[1]!.ruta).toBe(a[1]!.ruta); // places idéntico: misma llave
    expect(readdirSync(join(dir, 'crudo/2026/12/15'))).toHaveLength(3);
    expect(leer(a[0]!.ruta).equals(bytes(1))).toBe(true);
    expect(leer(b[0]!.ruta).equals(bytes(2))).toBe(true);
    expect(leer(a[1]!.ruta).equals(bytes(3))).toBe(true);
  });

  it('una copia canónica dañada no bloquea el día: la nueva se guarda aparte', () => {
    nuevoDir();
    const primero = guardarCrudo(dir, '2026-12-15', bytes(1, 2), bytes(3));
    writeFileSync(primero[0]!.ruta, Buffer.alloc(0));
    const r = guardarCrudo(dir, '2026-12-15', bytes(1, 2), bytes(3));
    expect(r[0]!.estado).toBe('variante');
    expect(leer(r[0]!.ruta).equals(bytes(1, 2))).toBe(true);
  });

  it('crear sin pisar: si otro proceso ya creó la ruta, no la reemplaza', () => {
    nuevoDir();
    const ruta = join(dir, 'crudo/2026/12/15/prices.xml.gz');
    expect(crearSinPisar(ruta, bytes(1))).toBe(true);
    expect(crearSinPisar(ruta, bytes(2))).toBe(false);
    expect(leer(ruta).equals(bytes(1))).toBe(true);
    expect(readdirSync(join(dir, 'crudo/2026/12/15'))).toEqual(['prices.xml.gz']);
  });

  it('un segundo intento distinto no pisa la copia buena: se guarda aparte', () => {
    nuevoDir();
    const primero = guardarCrudo(dir, '2026-12-15', bytes(1, 2), bytes(3));
    const r = guardarCrudo(dir, '2026-12-15', bytes(9), bytes(3));
    expect(r[0]!.estado).toBe('variante');
    expect(r[0]!.ruta).not.toBe(primero[0]!.ruta);
    expect(leer(primero[0]!.ruta).equals(bytes(1, 2))).toBe(true);
    const archivos = readdirSync(join(dir, 'crudo/2026/12/15')).sort();
    expect(archivos).toHaveLength(3);
  });
});
