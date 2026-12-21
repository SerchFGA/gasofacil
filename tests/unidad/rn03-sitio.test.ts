// RN-03 (T-008 PR B): el sitio nunca lee la razón social. Todo lo que publica la web sale de
// src/, y src/ solo puede leer las vistas `estaciones_publicas` (0004) y `estaciones_ubicacion`
// (0005), que no la tienen.
// Una mención en un comentario también falla: es más barato reescribir el comentario que revisar
// a mano si es solo un comentario. Hoy src/ no tiene consultas; la guarda queda para T-013, que
// las escribe con el nombre de la tabla literal (nunca interpolado) para que se pueda revisar.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : [ruta];
  });
}

// `estaciones` como tabla: después de FROM, JOIN, INTO, UPDATE o una coma (join implícito), con
// esquema (`main.`), corchetes, comillas o paréntesis. `\b` deja pasar `estaciones_publicas`.
const TABLA =
  /\b(from|join|into|update)\s*[([`"']?\s*([[`"']?main[\]`"']?\s*\.\s*)?[[`"']?estaciones\b/i;
// Join con coma: dentro de un FROM, antes del punto y coma.
const COMA = /(?<!\.)\bfrom\b[^;]*?,\s*([[`"']?main[\]`"']?\s*\.\s*)?[[`"']?estaciones\b/i;

const PROHIBIDO = [
  { patron: /raz[oó]n[\W_]*social|raz_social/i, motivo: 'menciona la razón social' },
  { patron: /nombre_mostrado/i, motivo: 'usa la columna sin uso nombre_mostrado' },
  { patron: TABLA, motivo: 'lee la tabla estaciones' },
  { patron: COMA, motivo: 'lee la tabla estaciones (join con coma)' },
  // Una tabla interpolada en SQL no se puede revisar con esta guarda.
  {
    patron: /\b(from|join)\s+\$\{/i,
    motivo: 'interpola el nombre de una tabla en SQL',
  },
];

describe('RN-03 en el sitio', () => {
  it('ningún archivo de src/ menciona la razón social ni lee la tabla estaciones', () => {
    const fallas: string[] = [];
    for (const ruta of archivos('src'))
      for (const p of PROHIBIDO)
        if (p.patron.test(readFileSync(ruta, 'utf8'))) fallas.push(`${ruta}: ${p.motivo}`);
    expect(fallas).toEqual([]);
  });

  const atrapa = (t: string) => PROHIBIDO.some((p) => p.patron.test(t));

  it('los patrones atrapan las formas comunes', () => {
    for (const t of [
      'e.razon_social',
      'razonSocial',
      'Razón social',
      'RAZON  SOCIAL',
      'raz_social',
      'SELECT nombre_mostrado FROM estaciones_publicas',
      'SELECT * FROM estaciones',
      'JOIN estaciones e',
      'from "estaciones"',
      'FROM main.estaciones',
      'FROM [estaciones]',
      'FROM (estaciones)',
      'FROM estaciones_publicas p, estaciones e WHERE',
      'FROM ${tabla}',
      'FROM "main"."estaciones"',
      'FROM [main].[estaciones]',
      'FROM(SELECT 1) x, estaciones e',
    ])
      expect(atrapa(t), t).toBe(true);
  });

  it('deja pasar la vista y el texto que solo habla de estaciones', () => {
    for (const t of [
      'SELECT * FROM estaciones_publicas',
      'JOIN estaciones_publicas p ON p.place_id = x.place_id',
      'Las estaciones más baratas de tu municipio',
      'precio, estaciones cercanas y ahorro',
      'Array.from(lista, estaciones)',
    ])
      expect(atrapa(t), t).toBe(false);
  });
});
