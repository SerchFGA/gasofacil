// Guías con datos propios (RF-018): la cifra sale del dato y calla si no lo hay.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LLANTAS_PCT } from '../../config/parametros.json';
import { cifraDe } from '../../src/lib/guias';

const p = { regular: 2390, premium: 2561 };
const ciudad = (nombre: string, centavos: number) => ({
  estado_slug: 'e',
  slug: 'm',
  nombre,
  centavos,
});

describe('cifra de cada guía', () => {
  it('sale de los promedios del día', () => {
    expect(cifraDe('premium', p, 40, [])?.valor).toBe('$68.40');
    expect(cifraDe('litro', p, 40, [])?.valor).toBe('$23.90');
    expect(cifraDe('llantas', p, 40, [])?.valor).toBe('$47.80');
    expect(cifraDe('tanque', p, 40, [])?.valor).toBe('$956.00');
    const f = cifraDe('frontera', p, 40, [ciudad('Juárez', 2200), ciudad('Reynosa', 2100)])!;
    expect(f.valor).toBe('$2.90');
    expect(f.texto).toContain('Reynosa');
  });
  it('sin dato, o si la frase dejaría de ser cierta, no hay cifra', () => {
    expect(cifraDe('litro', {}, 40, [])).toBeNull();
    expect(cifraDe('premium', { regular: 2390 }, 40, [])).toBeNull();
    expect(cifraDe('premium', { regular: 2390, premium: 2300 }, 40, [])).toBeNull();
    expect(cifraDe('frontera', p, 40, [])).toBeNull();
    expect(cifraDe('frontera', p, 40, [ciudad('Tijuana', 2500)])).toBeNull();
  });
});

it('cada guía trae fuentes, fecha que ya pasó, título y descripción que caben, y ningún precio escrito', () => {
  const dir = 'src/content/guias';
  const hoy = new Date().toISOString().slice(0, 10);
  for (const n of readdirSync(dir)) {
    const t = readFileSync(`${dir}/${n}`, 'utf8');
    const campo = (c: string) => t.match(new RegExp(`^${c}: '?(.+?)'?$`, 'm'))?.[1] ?? '';
    expect(campo('titulo_seo').length + ' | gasofacil'.length, n).toBeLessThanOrEqual(65);
    expect(campo('descripcion').length, n).toBeLessThanOrEqual(160);
    expect(campo('descripcion').length, n).toBeGreaterThan(80);
    expect(campo('verificado_el') <= hoy, n).toBe(true);
    expect(t, n).toMatch(/^fuentes:\n {2}- nombre: .+\n {4}url: https:\/\//m);
    expect(t, n).not.toMatch(/\$\s?\d|\d\s*(pesos|centavos)/i);
    expect(t.includes('\u2014'), n).toBe(false);
  }
});

it('el porcentaje de las llantas es el mismo en la placa y en el texto', () => {
  expect(readFileSync('src/content/guias/gastar-menos-gasolina.md', 'utf8')).toContain(
    `Traer las llantas con la presión incorrecta: ${LLANTAS_PCT} % más.`,
  );
});
