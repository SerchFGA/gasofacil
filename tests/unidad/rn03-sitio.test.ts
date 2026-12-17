// RN-03 (T-008 PR B): el sitio nunca lee la razón social. Todo lo que publica la web sale de
// src/, y src/ solo puede leer la vista `estaciones_publicas` (migración 0004), que no la tiene.
// Una mención en un comentario también falla: es más barato reescribir el comentario que revisar
// a mano si es solo un comentario.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : [ruta];
  });
}

const PROHIBIDO = [
  { patron: /raz[oó]n[_\s-]?social|razonsocial|raz_social/i, motivo: 'menciona la razón social' },
  // La tabla `estaciones` tiene la razón social; la vista pública no.
  { patron: /\b(from|join)\s+["'`]?estaciones\b(?!_publicas)/i, motivo: 'lee la tabla estaciones' },
];

describe('RN-03 en el sitio', () => {
  it('ningún archivo de src/ menciona la razón social ni lee la tabla estaciones', () => {
    const fallas: string[] = [];
    for (const ruta of archivos('src'))
      for (const p of PROHIBIDO)
        if (p.patron.test(readFileSync(ruta, 'utf8'))) fallas.push(`${ruta}: ${p.motivo}`);
    expect(fallas).toEqual([]);
  });

  it('los patrones atrapan las formas comunes y dejan pasar la vista', () => {
    const [razon, tabla] = PROHIBIDO;
    for (const t of ['e.razon_social', 'razonSocial', 'Razón social', 'raz_social'])
      expect(razon!.patron.test(t), t).toBe(true);
    for (const t of ['SELECT * FROM estaciones', 'JOIN estaciones e', 'from "estaciones"'])
      expect(tabla!.patron.test(t), t).toBe(true);
    expect(tabla!.patron.test('SELECT * FROM estaciones_publicas')).toBe(false);
  });
});
