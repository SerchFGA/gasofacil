// RN-02: un combustible que la ingesta mandó a cuarentena no desaparece en silencio de la ficha.
import { describe, expect, it } from 'vitest';
import { abrirSqlite, aplicarMigraciones } from '../../scripts/ingesta/db-sqlite.ts';
import { CONSULTAS_SITIO, type Cuarentena } from '../../src/lib/datos/consultas';
import { enOrden, sinPublicar } from '../../src/lib/sin-publicar';

const HOY = '2026-12-30';
const q = (mas: Partial<Cuarentena> = {}): Cuarentena => ({
  producto: 'diesel',
  fecha: HOY,
  motivo: 'CONFLICTO_DUPLICADO',
  valores: '27|25.2',
  ...mas,
});
const texto = (c: Cuarentena) => sinPublicar([c], [], HOY)[0]?.texto;

describe('sinPublicar', () => {
  it('dice los dos precios, del menor al mayor y con centavos', () => {
    expect(texto(q())).toBe(
      'La CNE trae dos precios distintos, $25.20 y $27.00. Confírmalo en la estación.',
    );
    expect(texto(q({ valores: '26.95|1|26.99' }))).toContain(
      '3 precios distintos, $1.00, $26.95 y $26.99.',
    );
  });
  it('lo ilegible no se copia', () => {
    const t = texto(q({ motivo: 'PRECIO_INVALIDO', valores: '<b>x</b>|0' }));
    expect(t).toBe('El precio que trae la CNE no es válido. Confírmalo en la estación.');
    expect(texto(q({ valores: 'x|27' }))).toBe(t);
  });
  it('solo cuenta lo del dato vigente, y no si ese combustible sí tiene precio', () => {
    expect(sinPublicar([q({ fecha: '2026-12-29' })], [], HOY)).toEqual([]);
    expect(sinPublicar([q()], [{ producto: 'diesel' }], HOY)).toEqual([]);
    expect(sinPublicar([q()], [{ producto: 'regular' }], HOY)).toHaveLength(1);
    expect(sinPublicar([q()], [], null)).toEqual([]);
  });
});

it('una regular en conflicto va primero en el letrero, no al final', () => {
  const sin = sinPublicar([q({ producto: 'regular' })], [], HOY);
  const filas = [{ producto: 'premium' as const }, { producto: 'diesel' as const }];
  expect(enOrden(filas, sin).map((f) => f.producto)).toEqual(['regular', 'premium', 'diesel']);
});

it('la consulta trae la última de cada combustible de esa estación', () => {
  const db = abrirSqlite(':memory:');
  aplicarMigraciones(db, 'migrations');
  const ins = db.prepare('INSERT INTO cuarentena VALUES (?, ?, ?, ?, ?)');
  ins.run(1, 'diesel', '2026-12-29', 'CONFLICTO_DUPLICADO', '27|26');
  ins.run(1, 'diesel', HOY, 'CONFLICTO_DUPLICADO', '27|25.2');
  ins.run(1, 'premium', '2026-12-28', 'PRECIO_INVALIDO', '0');
  ins.run(2, 'regular', HOY, 'PRECIO_INVALIDO', '0');
  const filas = db.prepare(CONSULTAS_SITIO.cuarentena).all(1);
  expect(filas).toEqual([
    q(),
    q({ producto: 'premium', fecha: '2026-12-28', motivo: 'PRECIO_INVALIDO', valores: '0' }),
  ]);
});
