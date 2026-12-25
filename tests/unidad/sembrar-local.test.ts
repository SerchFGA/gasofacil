// T-013 bloque 2: la siembra local nunca puede ir a la D1 de producción. `cf d1 migrations apply`
// va a la base remota si le falta `--local`, y el binding de cloudflare.config.ts lleva el id de
// producción.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  argumentosAplicar,
  CARPETAS_BORRADAS,
  idDeLaBase,
  motivoParaNegarse,
} from '../../tools/sembrar-local.mjs';

describe('siembra local', () => {
  it('los argumentos de cf llevan --local fijo y nunca --remote', () => {
    const a = argumentosAplicar('f3f0170b-886b-4048-aa78-d0402a4329c2', '.cloudflare/semilla');
    expect(a.slice(0, 3)).toEqual(['d1', 'migrations', 'apply']);
    expect(a).toContain('--local');
    expect(a.join(' ')).not.toMatch(/remote/);
  });

  it('el script no arma los argumentos de otra forma', () => {
    const fuente = readFileSync('tools/sembrar-local.mjs', 'utf8');
    expect(fuente).toContain("'--local'");
    expect(fuente).not.toMatch(/--remote|remote:/);
    expect(fuente.match(/execFileSync\(/g)).toHaveLength(1); // una sola llamada a cf
    // Y esa llamada usa los argumentos de argumentosAplicar, no unos armados a mano.
    expect(fuente).toMatch(
      /execFileSync\(process\.execPath, \[cf, \.\.\.argumentosAplicar\(id, carpeta\)\]/,
    );
  });

  it('se niega a correr con un token de Cloudflare en el entorno', () => {
    expect(motivoParaNegarse({})).toBeNull();
    expect(motivoParaNegarse({ CLOUDFLARE_API_TOKEN: 'x' })).toMatch(/token/);
    expect(motivoParaNegarse({ CLOUDFLARE_D1_TOKEN: 'x' })).toMatch(/token/);
  });

  it('solo borra la base local de D1 y su carpeta de trabajo', () => {
    expect(CARPETAS_BORRADAS.map((c) => c.replaceAll('\\', '/'))).toEqual([
      '.cloudflare/state/v3/d1',
      '.cloudflare/semilla',
    ]);
  });

  it('cloudflare.config.ts no enciende el binding remoto de D1 en desarrollo', () => {
    const config = readFileSync('cloudflare.config.ts', 'utf8');
    expect(config).not.toMatch(/\bremote\s*:/);
    expect(idDeLaBase(config)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
